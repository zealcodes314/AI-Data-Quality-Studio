# AI Data Quality & Cleansing Studio

A web-based application built with **Python, Flask, and Pandas** that lets you upload an Excel or CSV file, instantly see a data quality report, clean common issues in one click, and export the result — all from a simple browser dashboard.

---

## Features

- Upload CSV and Excel (`.csv`, `.xlsx`, `.xls`) files
- Preview the first 10 rows of your dataset
- Detect missing values
- Detect duplicate records
- Validate email addresses and phone numbers (auto-detects the relevant column by name)
- Generate an overall **Data Quality Score** (out of 100)
- Clean data in one click: removes duplicates, fills missing values
- Export the cleaned dataset as an Excel file
- Reset the workspace to start over
- **Upload/clean history logged to a local SQLite database** (filename, timestamp, quality score)
- **Visual highlighting in the data preview** — duplicate rows, missing cells, and invalid emails/phones are color-coded directly in the table
- **Downloadable PDF Data Quality Report** — a professional one-click report with column profiling, issue counts, and a data sample
- **Enterprise-style dashboard** — workflow stepper, system status indicator, and professional footer
- **Drag & drop file upload** — drop a file directly onto the upload zone
- **Visual analytics charts** — a bar chart of missing values per column and a donut chart of the quality score breakdown
- **Recent Uploads panel** — see the last 10 upload/clean events right in the dashboard
- **Sortable, searchable data preview** — click any column header to sort, type to filter rows instantly
- Modern, responsive dashboard UI matching the project's logo colors
- *(Upcoming)* AI-based cleaning recommendations

---

## Tech Stack

| Layer      | Technology            |
|------------|------------------------|
| Backend    | Python, Flask          |
| Data engine | Pandas, openpyxl       |
| PDF reports | ReportLab              |
| Charts     | Custom vanilla JS/SVG (no external library or CDN) |
| Database   | SQLite (built into Python) &mdash; logs upload/clean history |
| Frontend   | HTML (Jinja templates), CSS, vanilla JavaScript |

---

## Project Structure

```
dq_studio/
├── app.py                 # Flask backend — routes & data logic
├── requirements.txt        # Python dependencies
├── README.md
├── templates/
│   ├── layout.html         # Base template (navbar, shared head/scripts)
│   └── index.html          # Dashboard page (extends layout.html)
├── static/
│   ├── style.css           # All dashboard styling
│   ├── script.js            # Front-end logic (talks to the Flask routes)
│   └── logo.png             # Project logo used in the navbar
└── uploads/                # Uploaded files are temporarily saved here
```

---

## Setup & Installation

1. **Clone / copy the project folder**, then open it in VS Code.

2. **Create a virtual environment** (recommended):
   ```bash
   python -m venv venv
   ```
   Activate it:
   - Windows: `venv\Scripts\activate`
   - macOS/Linux: `source venv/bin/activate`

3. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

4. **Run the app:**
   ```bash
   python app.py
   ```

5. **Open your browser** at:
   ```
   http://127.0.0.1:5000
   ```

---

## How to Use

1. Click **Choose File** and pick a `.csv`, `.xlsx`, or `.xls` file.
2. Click **Upload File** — the dashboard shows a data preview, quality score, and metadata.
3. Click **Clean Data** to remove duplicate rows and fill missing values (numeric columns are filled with the column mean, text columns with `"Unknown"`).
4. Click **Export Excel** to download the cleaned dataset.
5. Click **Reset** to clear the workspace and start again.

---

## How the Data Quality Score Works

The score (0–100) combines up to four checks, weighted like this:

| Check              | Weight | Notes                                    |
|---------------------|--------|-------------------------------------------|
| Completeness        | 40%    | Based on how many cells are missing       |
| Uniqueness           | 30%    | Based on how many rows are duplicates     |
| Email validity       | 15%    | Only applied if a column named like "email" is found |
| Phone validity        | 15%    | Only applied if a column named like "phone"/"mobile"/"contact" is found |

If your file has no email or phone column, that weight is automatically redistributed across the remaining checks, so the score always scales to 100.

---

## Upload History (SQLite)

Every time you upload a file or run Clean Data, an entry is logged to a local
SQLite database (`history.db`, created automatically on first run) with the
filename, event type (`upload` or `clean`), row/column counts, quality score,
and a timestamp.

You can view the raw log by visiting:
```
http://127.0.0.1:5000/history
```
This returns the 50 most recent events as JSON. Unlike the in-memory dataset
(which resets if the server restarts), this history persists across restarts
since it's written to disk.

---

## Known Limitations (good to mention in your project report)

- The uploaded dataset is kept in a single server-side variable rather than a database, so it's designed for **one user at a time** — ideal for a demo or final-year project, but not for multiple simultaneous users.
- Email/phone validation uses simple pattern matching (regex), not a live verification service — it flags *obviously* malformed entries, not ones that are structurally valid but non-existent.
- Cleaning fixes missing values and duplicates automatically, but does not attempt to "correct" invalid emails/phones, since guessing the right fix could introduce wrong data.

---

## Future Improvements

- AI-based cleaning suggestions (e.g. suggesting standardized formats, or flagging likely typos)
- Session-based storage so multiple users can work at once
- Support for more file types (e.g. `.json`, `.parquet`)
- Downloadable data quality report (PDF/CSV) alongside the cleaned Excel file

---

## Author

Built as a final-year project — feel free to customize the branding, scoring weights, or cleaning rules to fit your own dataset needs.
