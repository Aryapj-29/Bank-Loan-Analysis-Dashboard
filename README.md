# Bank Loan Analysis Dashboard — Python

A beginner-friendly localhost dashboard for analysing bank-loan portfolios. Upload an Excel or CSV file and the Python server recalculates every KPI, chart, insight, filter, and record preview.

## Features

- Excel (`.xlsx`, `.xls`) and CSV uploads
- Flexible column names with automatic category derivation
- 10 interactive filters and 12 portfolio charts
- Approval, rejection, default, income, credit-score, DTI, purpose, gender, employment, and monthly-trend analysis
- Three downloadable synthetic test portfolios
- All uploaded data stays on your computer and is stored only in memory

## Run on Windows

Double-click `run_local.bat`. On the first run it creates a private Python environment and installs the required packages. The dashboard opens at:

```text
http://localhost:3000
```

## Run manually

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

## Test

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

## Expected upload columns

The first worksheet is analysed. Common headings such as `Loan_ID`, `Application_Date`, `Annual_Income`, `Credit_Score`, `Loan_Amount`, `Application_Status`, `Loan_Purpose`, `Employment_Type`, `Property_Area`, `Debt_to_Income_Ratio`, and `Default_Status` are recognised. Spaces or underscores are accepted, and missing analytical categories are derived automatically.

All included records are synthetic and intended for learning and portfolio demonstration.
