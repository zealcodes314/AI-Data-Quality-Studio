"""
AI Data Quality & Cleansing Studio
----------------------------------
A simple Flask + Pandas backend that lets a user upload a CSV/Excel file,
see a data quality report, clean the data (remove duplicates + fill
missing values), validate email/phone columns, and export the cleaned
file as Excel.

Beginner-friendly notes:
- We keep the currently loaded dataset in a single global variable
  (`current_data`). This is fine for a final-year project / single-user
  demo, but is NOT safe for multiple users at the same time in production.
  A production version would store the DataFrame per user session
  (e.g. in a database or a temp file keyed by session id) instead.
"""

import os
import re
import sqlite3
from datetime import datetime
from io import BytesIO

import pandas as pd
from flask import Flask, render_template, request, jsonify, send_file
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
)

app = Flask(__name__)

UPLOAD_FOLDER = os.path.join(os.path.dirname(__file__), "uploads")
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER

DB_PATH = os.path.join(os.path.dirname(__file__), "history.db")

ALLOWED_EXTENSIONS = {"csv", "xlsx", "xls"}

# Basic, beginner-friendly validation patterns.
# (Not meant to catch every edge case — just obviously malformed values.)
EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
PHONE_REGEX = re.compile(r"^\+?[0-9]{7,15}$")

# Holds the dataset currently being worked on.
current_data = {
    "df": None,          # the pandas DataFrame
    "filename": None,    # original uploaded filename
    "cleaned": False,    # whether Clean Data has been run
}


# ---------------------------------------------------------------------
# SQLite: upload history logging
# ---------------------------------------------------------------------

def init_db():
    """Create the history table if it doesn't already exist."""
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS upload_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            event_type TEXT NOT NULL,      -- 'upload' or 'clean'
            quality_score REAL,
            rows INTEGER,
            columns INTEGER,
            timestamp TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()


def log_history(filename, event_type, quality_score, rows, columns):
    """Insert one row into the history log. Never blocks the main request on failure."""
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.execute(
            "INSERT INTO upload_history (filename, event_type, quality_score, rows, columns, timestamp) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (filename, event_type, quality_score, rows, columns, datetime.now().isoformat(timespec="seconds")),
        )
        conn.commit()
        conn.close()
    except Exception as exc:  # noqa: BLE001 - logging must never crash the app
        print(f"[history log warning] Could not write to database: {exc}")


init_db()


# ---------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------

def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def read_file(filepath, filename):
    if filename.lower().endswith(".csv"):
        return pd.read_csv(filepath)
    return pd.read_excel(filepath)


def find_column(df, keywords):
    """Find the first column whose name contains any of the given keywords."""
    for col in df.columns:
        col_lower = str(col).lower()
        if any(keyword in col_lower for keyword in keywords):
            return col
    return None


def is_valid_email(value):
    text = str(value).strip()
    if text == "" or text.lower() == "nan":
        return False
    return bool(EMAIL_REGEX.match(text))


def is_valid_phone(value):
    text = str(value).strip()
    if text == "" or text.lower() == "nan":
        return False
    digits_only = re.sub(r"[\s\-\(\)]", "", text)
    return bool(PHONE_REGEX.match(digits_only))


def validate_email_column(df):
    """Return (column_name, invalid_count) or (None, None) if no email column found."""
    col = find_column(df, ["email", "mail"])
    if col is None:
        return None, None
    invalid_count = int((~df[col].apply(is_valid_email)).sum())
    return col, invalid_count


def validate_phone_column(df):
    """Return (column_name, invalid_count) or (None, None) if no phone column found."""
    col = find_column(df, ["phone", "mobile", "contact", "tel"])
    if col is None:
        return None, None
    invalid_count = int((~df[col].apply(is_valid_phone)).sum())
    return col, invalid_count


def get_score_breakdown(df):
    """
    Same weighted logic as calculate_quality_score, but returns the
    individual component scores (0-100 each) so the front-end can render
    a breakdown chart (e.g. a donut showing completeness vs uniqueness
    vs email/phone validity).
    """
    rows, cols = df.shape
    total_cells = rows * cols
    if total_cells == 0 or rows == 0:
        return []

    missing = df.isnull().sum().sum()
    duplicates = df.duplicated().sum()
    completeness_score = 1 - (missing / total_cells)
    uniqueness_score = 1 - (duplicates / rows)

    _, invalid_emails = validate_email_column(df)
    _, invalid_phones = validate_phone_column(df)

    breakdown = [
        {"label": "Completeness", "value": round(completeness_score * 100, 1)},
        {"label": "Uniqueness", "value": round(uniqueness_score * 100, 1)},
    ]
    if invalid_emails is not None:
        breakdown.append({"label": "Email validity", "value": round((1 - invalid_emails / rows) * 100, 1)})
    if invalid_phones is not None:
        breakdown.append({"label": "Phone validity", "value": round((1 - invalid_phones / rows) * 100, 1)})
    return breakdown


def get_column_missing_counts(df):
    """Missing value count per column, used to drive the analytics bar chart."""
    counts = df.isnull().sum()
    return [{"column": str(col), "missing": int(counts[col])} for col in df.columns]


def get_metadata(df):
    rows, cols = df.shape
    email_col, invalid_emails = validate_email_column(df)
    phone_col, invalid_phones = validate_phone_column(df)

    return {
        "rows": int(rows),
        "columns": int(cols),
        "missing_values": int(df.isnull().sum().sum()),
        "duplicate_rows": int(df.duplicated().sum()),
        "email_column": email_col,
        "invalid_emails": invalid_emails,
        "phone_column": phone_col,
        "invalid_phones": invalid_phones,
        "score_breakdown": get_score_breakdown(df),
        "column_missing_counts": get_column_missing_counts(df),
    }


def calculate_quality_score(df):
    """
    Quality score out of 100, built from up to four checks:
    - completeness   (fewer missing values is better)
    - uniqueness      (fewer duplicate rows is better)
    - email validity  (only if an email column exists)
    - phone validity  (only if a phone column exists)

    Weights are redistributed automatically if a column type isn't present,
    so the score always adds up to 100.
    """
    rows, cols = df.shape
    total_cells = rows * cols

    if total_cells == 0 or rows == 0:
        return 0.0

    missing = df.isnull().sum().sum()
    duplicates = df.duplicated().sum()
    completeness_score = 1 - (missing / total_cells)
    uniqueness_score = 1 - (duplicates / rows)

    _, invalid_emails = validate_email_column(df)
    _, invalid_phones = validate_phone_column(df)

    scores = {"completeness": (completeness_score, 0.4), "uniqueness": (uniqueness_score, 0.3)}

    if invalid_emails is not None:
        scores["email"] = (1 - (invalid_emails / rows), 0.15)
    if invalid_phones is not None:
        scores["phone"] = (1 - (invalid_phones / rows), 0.15)

    # Redistribute weight proportionally so total weight always equals 1.0
    total_weight = sum(weight for _, weight in scores.values())
    final_score = sum((value * weight) for value, weight in scores.values()) / total_weight * 100

    return round(max(0, min(100, final_score)), 1)


def get_preview(df, email_col=None, phone_col=None, max_rows=20000):
    """
    Return the table as plain strings, plus a `row_flags` list (same order
    as `rows`) marking which cells/rows have data quality issues, so the
    front-end can highlight them:
      - duplicate:      this row is a duplicate of another row
      - missing_cols:   which column names are empty in this row
      - invalid_email:  the email column value fails the format check
      - invalid_phone:  the phone column value fails the format check
    Capped at max_rows (default 20,000) as a safety limit for very large
    files — the front-end paginates the results so the browser stays fast.
    """
    total_rows = len(df)
    limited = total_rows > max_rows
    preview_df_raw = df.head(max_rows if limited else total_rows)

    missing_mask_df = df.isnull()
    dup_series = df.duplicated(keep=False)
    email_valid_series = df[email_col].apply(is_valid_email) if email_col else None
    phone_valid_series = df[phone_col].apply(is_valid_phone) if phone_col else None

    row_flags = []
    for idx in preview_df_raw.index:
        missing_cols = [str(c) for c in df.columns if bool(missing_mask_df.loc[idx, c])]
        row_flags.append({
            "duplicate": bool(dup_series.loc[idx]),
            "missing_cols": missing_cols,
            "invalid_email": bool(email_valid_series is not None and not email_valid_series.loc[idx]),
            "invalid_phone": bool(phone_valid_series is not None and not phone_valid_series.loc[idx]),
        })

    preview_df_display = preview_df_raw.fillna("")
    return {
        "columns": [str(c) for c in preview_df_display.columns],
        "rows": preview_df_display.astype(str).values.tolist(),
        "row_flags": row_flags,
        "email_column": email_col,
        "phone_column": phone_col,
        "total_rows": int(total_rows),
        "shown_rows": int(len(preview_df_raw)),
        "limited": limited,
    }


# ---------------------------------------------------------------------
# PDF report generation
# ---------------------------------------------------------------------

NAVY = colors.HexColor("#0b1a2e")
BLUE = colors.HexColor("#1451c4")
MINT = colors.HexColor("#2fe0a8")
INK_SOFT = colors.HexColor("#5b6b82")
LINE = colors.HexColor("#dce6f0")


def build_column_profile(df):
    """One row per column: data type, missing count, unique count, most common value."""
    profile_rows = [["Column", "Data type", "Missing", "Unique values", "Most common value"]]
    for col in df.columns:
        series = df[col]
        missing = int(series.isnull().sum())
        unique = int(series.nunique(dropna=True))
        mode_series = series.mode(dropna=True)
        most_common = str(mode_series.iloc[0]) if not mode_series.empty else "—"
        if len(most_common) > 28:
            most_common = most_common[:25] + "..."
        profile_rows.append([str(col), str(series.dtype), str(missing), str(unique), most_common])
    return profile_rows


def build_quality_report_pdf(df, filename, metadata, quality_score):
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("TitleCustom", parent=styles["Title"], fontName="Helvetica-Bold",
                                  fontSize=20, textColor=NAVY, spaceAfter=4)
    subtitle_style = ParagraphStyle("SubtitleCustom", parent=styles["Normal"], fontName="Helvetica",
                                     fontSize=10, textColor=INK_SOFT, spaceAfter=14)
    h2_style = ParagraphStyle("H2Custom", parent=styles["Heading2"], fontName="Helvetica-Bold",
                               fontSize=12.5, textColor=BLUE, spaceBefore=16, spaceAfter=8)
    body_style = ParagraphStyle("BodyCustom", parent=styles["Normal"], fontName="Helvetica",
                                 fontSize=9.5, textColor=colors.HexColor("#1a2634"), spaceAfter=6)

    def styled_table(data, col_widths, header_bg=NAVY):
        t = Table(data, colWidths=col_widths)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), header_bg),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.8),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f2f7fb")]),
            ("GRID", (0, 0), (-1, -1), 0.5, LINE),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ]))
        return t

    story = []
    story.append(Paragraph("Data Quality Report", title_style))
    story.append(Paragraph(
        f"File: <b>{filename}</b> &nbsp;|&nbsp; Generated: {datetime.now().strftime('%d %b %Y, %I:%M %p')} "
        f"&nbsp;|&nbsp; AI Data Quality &amp; Cleansing Studio",
        subtitle_style
    ))
    story.append(HRFlowable(width="100%", thickness=1, color=LINE))

    # --- Overview ---
    story.append(Paragraph("Overview", h2_style))
    overview_data = [
        ["Metric", "Value"],
        ["Rows", str(metadata["rows"])],
        ["Columns", str(metadata["columns"])],
        ["Missing values", str(metadata["missing_values"])],
        ["Duplicate rows", str(metadata["duplicate_rows"])],
        ["Email column detected", metadata["email_column"] or "Not detected"],
        ["Invalid emails", str(metadata["invalid_emails"]) if metadata["invalid_emails"] is not None else "N/A"],
        ["Phone column detected", metadata["phone_column"] or "Not detected"],
        ["Invalid phone numbers", str(metadata["invalid_phones"]) if metadata["invalid_phones"] is not None else "N/A"],
        ["Data Quality Score", f"{quality_score} / 100"],
    ]
    story.append(styled_table(overview_data, [9 * cm, 7.5 * cm]))

    # --- Column profile ---
    story.append(Paragraph("Column Profile", h2_style))
    profile_data = build_column_profile(df)
    story.append(styled_table(profile_data, [3.8 * cm, 2.6 * cm, 2.2 * cm, 2.6 * cm, 5.3 * cm]))

    # --- Sample data ---
    story.append(Paragraph("Sample Data (first 10 rows)", h2_style))
    sample_df = df.head(10).fillna("")
    sample_data = [[str(c) for c in sample_df.columns]] + sample_df.astype(str).values.tolist()
    n_cols = len(sample_df.columns)
    col_width = 16.5 * cm / max(n_cols, 1)
    story.append(styled_table(sample_data, [col_width] * n_cols, header_bg=BLUE))

    story.append(Spacer(1, 16))
    story.append(Paragraph(
        "This report was generated automatically by the AI Data Quality &amp; Cleansing Studio. "
        "Invalid emails/phone numbers are flagged for manual review and are not auto-corrected.",
        ParagraphStyle("Footnote", parent=body_style, fontSize=8, textColor=INK_SOFT)
    ))

    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, topMargin=1.6 * cm, bottomMargin=1.6 * cm,
                             leftMargin=1.6 * cm, rightMargin=1.6 * cm)
    doc.build(story)
    buffer.seek(0)
    return buffer


# ---------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/upload", methods=["POST"])
def upload():
    if "file" not in request.files:
        return jsonify({"error": "No file was sent."}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "No file selected."}), 400

    if not allowed_file(file.filename):
        return jsonify({"error": "Only CSV and Excel (.csv, .xlsx, .xls) files are supported."}), 400

    filepath = os.path.join(app.config["UPLOAD_FOLDER"], file.filename)
    file.save(filepath)

    try:
        df = read_file(filepath, file.filename)
    except Exception as exc:  # noqa: BLE001 - show the error to the user
        return jsonify({"error": f"Could not read the file: {exc}"}), 400

    current_data["df"] = df
    current_data["filename"] = file.filename
    current_data["cleaned"] = False

    metadata = get_metadata(df)
    quality_score = calculate_quality_score(df)

    log_history(file.filename, "upload", quality_score, metadata["rows"], metadata["columns"])

    return jsonify({
        "success": True,
        "filename": file.filename,
        "file_size_kb": round(os.path.getsize(filepath) / 1024, 1),
        "metadata": metadata,
        "quality_score": quality_score,
        "preview": get_preview(df, metadata["email_column"], metadata["phone_column"]),
    })


@app.route("/clean", methods=["POST"])
def clean():
    df = current_data["df"]
    if df is None:
        return jsonify({"error": "Please upload a file first."}), 400

    # 1. Remove duplicate rows
    df = df.drop_duplicates()

    # 2. Handle missing values
    #    - numeric columns -> fill with column mean
    #    - text columns    -> fill with "Unknown"
    for col in df.columns:
        if pd.api.types.is_numeric_dtype(df[col]):
            df[col] = df[col].fillna(df[col].mean())
        else:
            df[col] = df[col].fillna("Unknown")

    current_data["df"] = df
    current_data["cleaned"] = True

    metadata = get_metadata(df)
    quality_score = calculate_quality_score(df)

    log_history(current_data["filename"] or "unknown", "clean", quality_score, metadata["rows"], metadata["columns"])

    return jsonify({
        "success": True,
        "metadata": metadata,
        "quality_score": quality_score,
        "preview": get_preview(df, metadata["email_column"], metadata["phone_column"]),
    })


@app.route("/export", methods=["GET"])
def export():
    df = current_data["df"]
    if df is None:
        return jsonify({"error": "No data to export yet."}), 400

    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="Cleaned Data")
    output.seek(0)

    original_name = current_data["filename"] or "data.csv"
    base_name = os.path.splitext(original_name)[0]
    download_name = f"{base_name}_cleaned.xlsx"

    return send_file(
        output,
        as_attachment=True,
        download_name=download_name,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.route("/report", methods=["GET"])
def report():
    df = current_data["df"]
    if df is None:
        return jsonify({"error": "No data to generate a report from yet."}), 400

    filename = current_data["filename"] or "dataset"
    metadata = get_metadata(df)
    quality_score = calculate_quality_score(df)

    pdf_buffer = build_quality_report_pdf(df, filename, metadata, quality_score)

    base_name = os.path.splitext(filename)[0]
    download_name = f"{base_name}_quality_report.pdf"

    return send_file(
        pdf_buffer,
        as_attachment=True,
        download_name=download_name,
        mimetype="application/pdf",
    )


@app.route("/history", methods=["GET"])
def history():
    """Return the most recent upload/clean events logged in the database."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT filename, event_type, quality_score, rows, columns, timestamp "
        "FROM upload_history ORDER BY id DESC LIMIT 50"
    ).fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])


@app.route("/reset", methods=["POST"])
def reset():
    current_data["df"] = None
    current_data["filename"] = None
    current_data["cleaned"] = False
    return jsonify({"success": True})


if __name__ == "__main__":
    app.run(debug=True)
