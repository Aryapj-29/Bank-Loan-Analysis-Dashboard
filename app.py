from __future__ import annotations

import math
import re
import uuid
from io import BytesIO
from pathlib import Path
from typing import Any

import pandas as pd
from flask import Flask, jsonify, render_template, request, send_from_directory


BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
PURPOSES = ["Home", "Education", "Vehicle", "Business", "Personal", "Medical", "Debt Consolidation"]
JOBS = ["Salaried", "Self-Employed", "Government", "Business Owner", "Unemployed"]
CREDIT_BANDS = ["Poor", "Fair", "Good", "Very Good", "Excellent"]
INCOME_BANDS = ["Low Income", "Lower-Middle Income", "Middle Income", "Upper-Middle Income", "High Income"]
FILTERS = ["status", "purpose", "gender", "employment", "credit_category", "income_category", "area", "default_status", "year", "month"]
COLORS = {"Approved": "#1f9d72", "Rejected": "#d64b4b", "Pending": "#e39a2d"}

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024
datasets: dict[str, dict[str, Any]] = {}


def clean_key(value: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", str(value).lower())


def find_column(columns: dict[str, str], *aliases: str) -> str | None:
    for alias in aliases:
        if clean_key(alias) in columns:
            return columns[clean_key(alias)]
    return None


def numeric(series: pd.Series | None, default: float = 0) -> pd.Series:
    if series is None:
        return pd.Series(dtype="float64")
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce").fillna(default)
    cleaned = series.astype(str).str.replace(r"[^0-9.()-]", "", regex=True)
    negatives = cleaned.str.match(r"^\(.*\)$")
    values = pd.to_numeric(cleaned.str.replace(r"[()]", "", regex=True), errors="coerce").fillna(default)
    return values.where(~negatives, -values.abs())


def text_series(series: pd.Series | None, length: int, fallback: str = "Unknown") -> pd.Series:
    if series is None:
        return pd.Series([fallback] * length, dtype="object")
    result = series.fillna("").astype(str).str.strip()
    return result.mask(result.eq(""), fallback)


def title_series(series: pd.Series | None, length: int, fallback: str = "Unknown") -> pd.Series:
    result = text_series(series, length, fallback).str.title()
    return result.replace({"Self Employed": "Self-Employed", "Semi Urban": "Semi-Urban", "No Default": "No Default"})


def credit_band(value: float) -> str:
    return "Poor" if value < 580 else "Fair" if value < 670 else "Good" if value < 740 else "Very Good" if value < 800 else "Excellent"


def income_band(value: float) -> str:
    return "Low Income" if value < 300000 else "Lower-Middle Income" if value < 600000 else "Middle Income" if value < 1000000 else "Upper-Middle Income" if value < 1500000 else "High Income"


def loan_band(value: float) -> str:
    return "Small" if value < 200000 else "Medium" if value < 750000 else "Large" if value < 1500000 else "Very Large"


def normalize_dataframe(source: pd.DataFrame) -> pd.DataFrame:
    source = source.dropna(how="all").reset_index(drop=True).copy()
    if source.empty:
        raise ValueError("No usable loan records were found in the first worksheet.")
    columns = {clean_key(column): column for column in source.columns}
    count = len(source)

    def col(*aliases: str) -> pd.Series | None:
        name = find_column(columns, *aliases)
        return source[name] if name else None

    income = numeric(col("Annual_Income", "Annual Income", "ApplicantIncome", "Income")).reindex(source.index, fill_value=0)
    amount = numeric(col("Loan_Amount", "Loan Amount", "LoanAmount", "Requested Amount")).reindex(source.index, fill_value=0)
    credit = numeric(col("Credit_Score", "Credit Score", "CreditScore", "CIBIL Score")).reindex(source.index, fill_value=0).round()
    existing_debt = numeric(col("Existing_Debt", "Existing Debt", "Debt")).reindex(source.index, fill_value=0)
    rate_raw = numeric(col("Interest_Rate", "Interest Rate", "Rate")).reindex(source.index, fill_value=0)
    dti_source = col("Debt_to_Income_Ratio", "Debt to Income Ratio", "DTI", "Debt Income Ratio")
    dti = numeric(dti_source).reindex(source.index, fill_value=0) if dti_source is not None else existing_debt.div(income.replace(0, pd.NA)).fillna(0)
    if dti_source is not None:
        dti = dti.where(dti <= 1, dti / 100)
    rate = rate_raw.where(rate_raw <= 1, rate_raw / 100)

    status_raw = text_series(col("Application_Status", "Application Status", "Loan_Status", "Status"), count, "Pending").str.lower()
    status = status_raw.map(lambda value: "Approved" if "approv" in value else "Rejected" if "reject" in value or "declin" in value else "Pending")
    default_raw = text_series(col("Default_Status", "Default Status", "Default"), count, "No Default").str.lower()
    default_status = pd.Series(["Not Applicable"] * count, index=source.index)
    approved_mask = status.eq("Approved")
    default_status.loc[approved_mask] = default_raw.loc[approved_mask].map(lambda value: "Default" if "default" in value and "no" not in value else "No Default")

    date_source = col("Application_Date", "Application Date", "Date")
    dates = pd.to_datetime(date_source, errors="coerce") if date_source is not None else pd.Series(pd.NaT, index=source.index)
    year_source = text_series(col("Application_Year", "Application Year", "Year"), count, "")
    month_source = text_series(col("Application_Month", "Application Month", "Month"), count, "")
    years = year_source.str.extract(r"(20\d{2})", expand=False).fillna(dates.dt.year.astype("Int64").astype(str)).replace("<NA>", "Unknown")
    months = month_source.str[:3].str.title()
    months = months.where(months.isin(MONTHS), dates.dt.month.map(lambda value: MONTHS[int(value)-1] if pd.notna(value) else "Unknown"))
    formatted_dates = dates.dt.strftime("%d-%b-%Y").fillna(text_series(date_source, count, "Not provided") if date_source is not None else "Not provided")

    ids = text_series(col("Loan_ID", "Loan ID", "LoanID", "Application ID"), count, "")
    for position, index in enumerate(ids.index, start=1):
        if not ids.at[index]:
            ids.at[index] = f"UP{position:06d}"

    result = pd.DataFrame(index=source.index)
    result["id"] = ids
    result["date"] = formatted_dates
    result["month_year"] = months + " " + years
    result["year"] = years
    result["month"] = months
    result["gender"] = title_series(col("Gender", "Sex"), count)
    result["employment"] = title_series(col("Employment_Type", "Employment Type", "Employment", "Occupation"), count)
    result["income"] = income.astype(float)
    supplied_income_band = col("Income_Category", "Income Category")
    result["income_category"] = text_series(supplied_income_band, count) if supplied_income_band is not None else income.map(income_band)
    result["credit"] = credit.astype(float)
    supplied_credit_band = col("Credit_Score_Category", "Credit Score Category", "Credit Category")
    result["credit_category"] = text_series(supplied_credit_band, count) if supplied_credit_band is not None else credit.map(credit_band)
    result["amount"] = amount.astype(float)
    supplied_loan_band = col("Loan_Amount_Category", "Loan Amount Category", "Loan Category")
    result["loan_category"] = text_series(supplied_loan_band, count) if supplied_loan_band is not None else amount.map(loan_band)
    result["rate"] = rate.astype(float)
    result["purpose"] = title_series(col("Loan_Purpose", "Loan Purpose", "Purpose"), count)
    result["area"] = title_series(col("Property_Area", "Property Area", "Area"), count)
    result["status"] = status
    result["default_status"] = default_status
    result["dti"] = dti.astype(float)
    return result[result["amount"].ge(0)].reset_index(drop=True)


def load_workbook(file_object: Any, filename: str) -> pd.DataFrame:
    suffix = Path(filename).suffix.lower()
    if suffix == ".csv":
        source = pd.read_csv(file_object)
    elif suffix in {".xlsx", ".xls"}:
        source = pd.read_excel(file_object, sheet_name=0)
    else:
        raise ValueError("Please choose an Excel (.xlsx or .xls) or CSV file.")
    return normalize_dataframe(source)


def indian_number(value: float, decimals: int = 0) -> str:
    sign = "-" if value < 0 else ""
    value = abs(value)
    fixed = f"{value:.{decimals}f}"
    whole, _, fraction = fixed.partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while head:
            groups.insert(0, head[-2:])
            head = head[:-2]
        whole = ",".join(groups + [tail])
    return sign + whole + (("." + fraction) if decimals else "")


def rupees(value: float) -> str:
    return f"₹{indian_number(round(value))}"


def percent(value: float) -> str:
    return f"{value * 100:.1f}%"


def compact(value: float) -> str:
    if value >= 10_000_000:
        return f"₹{value / 10_000_000:.1f} Cr"
    if value >= 100_000:
        return f"₹{value / 100_000:.1f} L"
    return indian_number(round(value))


def safe_average(series: pd.Series) -> float:
    value = series.mean() if not series.empty else 0
    return 0 if pd.isna(value) or math.isinf(float(value)) else float(value)


def rows_for(frame: pd.DataFrame, field: str, labels: list[str], metric: str, approved_only: bool = False) -> list[dict[str, Any]]:
    rows = []
    for label in labels:
        subset = frame[frame[field].eq(label)]
        if approved_only:
            subset = subset[subset["status"].eq("Approved")]
        if metric == "sum":
            value = float(subset["amount"].sum())
        elif metric == "average":
            value = safe_average(subset["amount"])
        elif metric == "approval":
            value = float(subset["status"].eq("Approved").sum()) / max(1, len(subset))
        elif metric == "default":
            value = float(subset["default_status"].eq("Default").sum()) / max(1, int(subset["status"].eq("Approved").sum()))
        else:
            value = len(subset)
        rows.append({"label": label, "value": value})
    return rows


def option_values(frame: pd.DataFrame, field: str, preferred: list[str]) -> list[str]:
    actual = [str(value) for value in frame[field].dropna().unique() if str(value) not in {"", "Unknown"}]
    return [value for value in dict.fromkeys(preferred + actual) if value in actual]


def analyze(frame: pd.DataFrame, active_filters: dict[str, str] | None = None) -> dict[str, Any]:
    active_filters = {key: str((active_filters or {}).get(key, "All")) for key in FILTERS}
    filtered = frame
    for key, value in active_filters.items():
        if value != "All":
            filtered = filtered[filtered[key].astype(str).eq(value)]

    approved = filtered[filtered["status"].eq("Approved")]
    rejected = filtered[filtered["status"].eq("Rejected")]
    defaults = approved[approved["default_status"].eq("Default")]
    total = len(filtered)
    approval_rate = len(approved) / max(1, total)
    rejection_rate = len(rejected) / max(1, total)
    default_rate = len(defaults) / max(1, len(approved))

    status_rows = [{"label": label, "value": int(filtered["status"].eq(label).sum()), "color": COLORS[label]} for label in ["Approved", "Rejected", "Pending"]]
    purpose_rows = rows_for(filtered, "purpose", PURPOSES, "count")
    credit_rows = rows_for(filtered, "credit_category", CREDIT_BANDS, "approval")
    credit_default = rows_for(filtered, "credit_category", CREDIT_BANDS, "default")
    income_rows = rows_for(filtered, "income_category", INCOME_BANDS, "sum", True)
    status_amount = rows_for(filtered, "status", ["Approved", "Rejected", "Pending"], "sum")
    employment_rows = rows_for(filtered, "employment", JOBS, "average")
    purpose_default = rows_for(filtered, "purpose", PURPOSES, "default")
    loan_distribution = rows_for(filtered, "loan_category", ["Small", "Medium", "Large", "Very Large"], "count")
    month_rows = [{"label": f"{month} {year[-2:]}", "value": int((filtered["year"].eq(year) & filtered["month"].eq(month)).sum())} for year in ["2023", "2024", "2025"] for month in MONTHS]
    gender_rows = [{"label": label, "value": int((filtered["gender"].eq(label) & filtered["status"].eq("Approved")).sum()), "value2": int((filtered["gender"].eq(label) & filtered["status"].eq("Rejected")).sum())} for label in ["Male", "Female", "Other"]]
    dti_rows = [{"label": label, "value": safe_average(filtered.loc[filtered["status"].eq(label), "dti"]), "color": COLORS[label]} for label in ["Approved", "Rejected", "Pending"]]

    def top(rows: list[dict[str, Any]]) -> dict[str, Any]:
        return max(rows, key=lambda row: row["value"], default={"label": "No data", "value": 0})

    record_rows = []
    for row in filtered.head(8).to_dict("records"):
        record_rows.append({
            "id": row["id"], "date": row["date"], "purpose": row["purpose"], "employment": row["employment"],
            "income": rupees(row["income"]), "credit": indian_number(row["credit"]), "amount": rupees(row["amount"]),
            "status": row["status"], "default_status": row["default_status"],
        })

    return {
        "dataset_count": len(frame), "filtered_count": total, "filters": active_filters,
        "options": {
            "status": option_values(frame, "status", ["Approved", "Rejected", "Pending"]),
            "purpose": option_values(frame, "purpose", PURPOSES), "gender": option_values(frame, "gender", ["Male", "Female", "Other"]),
            "employment": option_values(frame, "employment", JOBS), "credit_category": option_values(frame, "credit_category", CREDIT_BANDS),
            "income_category": option_values(frame, "income_category", INCOME_BANDS), "area": option_values(frame, "area", ["Urban", "Semi-Urban", "Rural"]),
            "default_status": option_values(frame, "default_status", ["Default", "No Default", "Not Applicable"]),
            "year": sorted(option_values(frame, "year", [])), "month": option_values(frame, "month", MONTHS),
        },
        "kpis": [
            ["Total applications", indian_number(total), "neutral"], ["Loan amount requested", rupees(filtered["amount"].sum()), "neutral"],
            ["Approved loan amount", rupees(approved["amount"].sum()), "positive"], ["Approved applications", indian_number(len(approved)), "positive"],
            ["Rejected applications", indian_number(len(rejected)), "negative"], ["Approval rate", percent(approval_rate), "positive"],
            ["Rejection rate", percent(rejection_rate), "negative"], ["Average applicant income", rupees(safe_average(filtered["income"])), "neutral"],
            ["Average credit score", indian_number(safe_average(filtered["credit"])), "neutral"], ["Average interest rate", percent(safe_average(approved["rate"])), "warning"],
            ["Defaulted loan amount", rupees(defaults["amount"].sum()), "negative"], ["Default rate", percent(default_rate), "negative"],
        ],
        "approval_rate": approval_rate,
        "charts": {
            "status": status_rows, "status_amount": status_amount, "purpose": purpose_rows, "credit_approval": credit_rows,
            "income_amount": income_rows, "credit_default": credit_default, "employment_amount": employment_rows,
            "months": month_rows, "gender": gender_rows, "purpose_default": purpose_default,
            "loan_distribution": loan_distribution, "dti": dti_rows,
        },
        "insights": [
            ["Best approval rate", f"{top(credit_rows)['label']} · {percent(top(credit_rows)['value'])}"],
            ["Top loan purpose", f"{top(purpose_rows)['label']} · {indian_number(top(purpose_rows)['value'])} applications"],
            ["Largest approved income segment", f"{top(income_rows)['label']} · {compact(top(income_rows)['value'])}"],
            ["Highest-risk credit segment", f"{top(credit_default)['label']} · {percent(top(credit_default)['value'])}"],
            ["Peak application month", f"{top(month_rows)['label']} · {indian_number(top(month_rows)['value'])}"],
        ],
        "records": record_rows,
    }


def load_sample() -> pd.DataFrame:
    sample_path = PUBLIC_DIR / "Bank_Loan_Analysis_Dashboard.xlsx"
    return load_workbook(BytesIO(sample_path.read_bytes()), sample_path.name)


datasets["sample"] = {"name": "Built-in synthetic dataset", "frame": load_sample()}


@app.get("/")
def index():
    return render_template("index.html", initial=analyze(datasets["sample"]["frame"]))


@app.post("/api/analyze")
def analyze_endpoint():
    payload = request.get_json(silent=True) or {}
    dataset_id = str(payload.get("dataset_id", "sample"))
    dataset = datasets.get(dataset_id)
    if dataset is None:
        return jsonify({"error": "This uploaded dataset is no longer available. Restore the sample data or upload it again."}), 404
    return jsonify(analyze(dataset["frame"], payload.get("filters")))


@app.post("/api/upload")
def upload_endpoint():
    upload = request.files.get("file")
    if upload is None or not upload.filename:
        return jsonify({"error": "Choose an Excel or CSV file first."}), 400
    try:
        frame = load_workbook(upload.stream, upload.filename)
        if frame.empty:
            raise ValueError("No usable loan records were found.")
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    dataset_id = uuid.uuid4().hex
    datasets[dataset_id] = {"name": upload.filename, "frame": frame}
    return jsonify({
        "dataset_id": dataset_id, "source_name": upload.filename,
        "message": f"{indian_number(len(frame))} records loaded from {upload.filename}. All analyses have been refreshed.",
        "analysis": analyze(frame),
    })


@app.get("/downloads/<path:filename>")
def downloads(filename: str):
    return send_from_directory(PUBLIC_DIR, filename, as_attachment=True)


@app.errorhandler(413)
def file_too_large(_error):
    return jsonify({"error": "The selected file is larger than the 25 MB upload limit."}), 413


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=3000, debug=True, use_reloader=False)
