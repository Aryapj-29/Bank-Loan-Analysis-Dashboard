import io
import unittest

from app import app


class DashboardTests(unittest.TestCase):
    def setUp(self):
        app.config.update(TESTING=True)
        self.client = app.test_client()

    def test_dashboard_renders(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        html = response.get_data(as_text=True)
        self.assertIn("Bank Loan Analysis Dashboard", html)
        self.assertIn("Upload Excel or CSV", html)
        self.assertIn("Test different portfolio profiles", html)

    def test_analysis_filters_records(self):
        response = self.client.post("/api/analyze", json={"dataset_id": "sample", "filters": {"status": "Approved"}})
        self.assertEqual(response.status_code, 200)
        result = response.get_json()
        self.assertGreater(result["filtered_count"], 0)
        self.assertTrue(all(row["status"] == "Approved" for row in result["records"]))

    def test_excel_upload_refreshes_analysis(self):
        with open("public/sample-datasets/Balanced_Loan_Portfolio.xlsx", "rb") as workbook:
            response = self.client.post(
                "/api/upload",
                data={"file": (io.BytesIO(workbook.read()), "Balanced_Loan_Portfolio.xlsx")},
                content_type="multipart/form-data",
            )
        self.assertEqual(response.status_code, 200)
        result = response.get_json()
        self.assertEqual(result["analysis"]["dataset_count"], 1000)
        self.assertEqual(result["source_name"], "Balanced_Loan_Portfolio.xlsx")

    def test_dataset_downloads(self):
        response = self.client.get("/downloads/sample-datasets/Prime_Retail_Loans.xlsx")
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.data), 100_000)
        response.close()


if __name__ == "__main__":
    unittest.main()
