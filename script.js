/* =========================================================
   AI Data Quality & Cleansing Studio — front-end logic
   Talks to the Flask routes: /upload, /clean, /export, /reset
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {

  // --- Help modal ---
  const helpLink    = document.getElementById('helpLink');
  const helpOverlay = document.getElementById('helpOverlay');
  const helpClose   = document.getElementById('helpClose');

  if (helpLink && helpOverlay) {
    helpLink.addEventListener('click', (e) => {
      e.preventDefault();
      helpOverlay.classList.add('open');
    });
    helpClose.addEventListener('click', () => helpOverlay.classList.remove('open'));
    helpOverlay.addEventListener('click', (e) => {
      if (e.target === helpOverlay) helpOverlay.classList.remove('open');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') helpOverlay.classList.remove('open');
    });
  }

  const fileInput  = document.getElementById('fileInput');
  const fileNameEl = document.getElementById('fileName');
  const btnUpload  = document.getElementById('btnUpload');
  const btnClean   = document.getElementById('btnClean');
  const btnExport  = document.getElementById('btnExport');
  const btnReport  = document.getElementById('btnReport');
  const btnReset   = document.getElementById('btnReset');
  const statusMsg  = document.getElementById('statusMsg');

  fileInput.addEventListener('change', () => {
    fileNameEl.textContent = fileInput.files[0] ? fileInput.files[0].name : 'No file selected';
  });

  // --- Drag & drop upload ---
  const dropZone = document.getElementById('dropZone');
  if (dropZone) {
    ['dragenter', 'dragover'].forEach(evt => {
      dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over');
      });
    });
    dropZone.addEventListener('drop', (e) => {
      const files = e.dataTransfer.files;
      if (files && files.length > 0) {
        fileInput.files = files;
        fileNameEl.textContent = files[0].name;
      }
    });
  }

  function setStatus(text, type) {
    statusMsg.textContent = text || '';
    statusMsg.className = type || '';
  }

  function setBusy(button, isBusy, defaultHtml) {
    button.disabled = isBusy;
    if (isBusy) {
      button.dataset.prevHtml = button.innerHTML;
      button.innerHTML = '<span class="btn-spinner"></span>Working…';
    } else {
      button.innerHTML = defaultHtml || button.dataset.prevHtml;
    }
  }

  function setStep(stepNumber) {
    const steps = document.querySelectorAll('#workflowStepper .step');
    steps.forEach((el) => {
      const n = parseInt(el.dataset.step, 10);
      el.classList.remove('active', 'done');
      if (n < stepNumber) el.classList.add('done');
      else if (n === stepNumber) el.classList.add('active');
    });
  }

  function updateScore(score) {
    const ring  = document.getElementById('scoreRing');
    const num   = document.getElementById('scoreNum');
    const title = document.getElementById('scoreTitle');
    const sub   = document.getElementById('scoreSub');

    if (score === null || score === undefined) {
      ring.style.background = 'conic-gradient(var(--line) 0deg, var(--line) 360deg)';
      num.textContent = '—';
      title.textContent = 'No dataset scored yet';
      sub.textContent = 'Upload a file to generate a quality score based on completeness, duplicates, and contact validity.';
      return;
    }

    const deg = (score / 100) * 360;
    let color = 'var(--mint)';
    if (score < 50) color = '#e2574c';
    else if (score < 80) color = '#f0a63e';

    ring.style.background = `conic-gradient(${color} ${deg}deg, var(--line) ${deg}deg)`;
    num.textContent = score;
    title.textContent = score >= 80 ? 'Good quality' : (score >= 50 ? 'Needs some cleaning' : 'Poor quality — clean recommended');
    sub.textContent = 'Score is based on completeness, duplicate rows, and email/phone validity (when those columns exist).';
  }

  function updateIssues(meta) {
    document.getElementById('missingCount').textContent = meta.missing_values;
    document.getElementById('dupCount').textContent = meta.duplicate_rows;

    const emailCountEl = document.getElementById('emailCount');
    const emailHintEl  = document.getElementById('emailColHint');
    if (meta.email_column) {
      emailCountEl.textContent = meta.invalid_emails;
      emailHintEl.textContent = `(${meta.email_column})`;
    } else {
      emailCountEl.textContent = 'N/A';
      emailHintEl.textContent = '(no email column found)';
    }

    const phoneCountEl = document.getElementById('phoneCount');
    const phoneHintEl  = document.getElementById('phoneColHint');
    if (meta.phone_column) {
      phoneCountEl.textContent = meta.invalid_phones;
      phoneHintEl.textContent = `(${meta.phone_column})`;
    } else {
      phoneCountEl.textContent = 'N/A';
      phoneHintEl.textContent = '(no phone column found)';
    }
  }

  function updateMetadata(meta, filename, sizeKb, cleaned) {
    document.getElementById('metaEmpty').style.display = 'none';
    document.getElementById('metaRows').style.display = 'block';
    document.getElementById('metaFilename').textContent = filename;
    document.getElementById('metaRowsCount').textContent = meta.rows;
    document.getElementById('metaColsCount').textContent = meta.columns;
    document.getElementById('metaSize').textContent = sizeKb ? `${sizeKb} KB` : '—';
    document.getElementById('metaStatus').textContent = cleaned ? 'Cleaned' : 'Raw upload';
    document.getElementById('metaEmailCol').textContent = meta.email_column || 'Not detected';
    document.getElementById('metaPhoneCol').textContent = meta.phone_column || 'Not detected';

    updateIssues(meta);
    updateCharts(meta);
  }

  // --- Analytics charts (pure JS/SVG, no external library or CDN needed) ---

  function renderBarChart(containerId, items) {
    const container = document.getElementById(containerId);
    if (!items || items.length === 0) {
      container.innerHTML = '';
      return false;
    }
    const max = Math.max(...items.map(i => i.value), 1);
    const rows = items.map(i => {
      const pct = max > 0 ? (i.value / max) * 100 : 0;
      return `
        <div class="bar-row">
          <span class="bar-label" title="${escapeHtml(i.label)}">${escapeHtml(i.label)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          <span class="bar-value">${i.value}</span>
        </div>`;
    }).join('');
    container.innerHTML = `<div class="bar-chart">${rows}</div>`;
    return true;
  }

  function renderDonutChart(containerId, items) {
    const container = document.getElementById(containerId);
    if (!items || items.length === 0) {
      container.innerHTML = '';
      return false;
    }
    const colors = ['#1451c4', '#22c3e6', '#2fe0a8', '#f0a63e'];
    const total = items.reduce((s, i) => s + i.value, 0) || 1;
    const radius = 45;
    const circumference = 2 * Math.PI * radius;
    let offsetAccum = 0;

    const segments = items.map((item, idx) => {
      const fraction = item.value / total;
      const dash = fraction * circumference;
      const gap = circumference - dash;
      const dashoffset = -offsetAccum;
      offsetAccum += dash;
      return `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="${colors[idx % colors.length]}" ` +
             `stroke-width="16" stroke-dasharray="${dash} ${gap}" stroke-dashoffset="${dashoffset}" ` +
             `transform="rotate(-90 60 60)" />`;
    }).join('');

    const legend = items.map((item, idx) => `
      <div class="donut-legend-item">
        <span class="donut-swatch" style="background:${colors[idx % colors.length]}"></span>
        ${escapeHtml(item.label)}: <b>${item.value}</b>
      </div>`).join('');

    container.innerHTML = `
      <div class="donut-wrap">
        <svg viewBox="0 0 120 120" width="140" height="140">${segments}</svg>
        <div class="donut-legend">${legend}</div>
      </div>`;
    return true;
  }

  function updateCharts(meta) {
    const missingEmpty = document.getElementById('missingChartEmpty');
    const missingChartEl = document.getElementById('missingChart');
    const scoreEmpty = document.getElementById('scoreChartEmpty');
    const scoreChartEl = document.getElementById('scoreChart');

    const missingItems = (meta.column_missing_counts || [])
      .map(c => ({ label: c.column, value: c.missing }));
    const hasMissingData = renderBarChart('missingChart', missingItems);
    missingEmpty.style.display = hasMissingData ? 'none' : 'block';
    missingChartEl.style.display = hasMissingData ? 'block' : 'none';

    const scoreItems = (meta.score_breakdown || [])
      .map(b => ({ label: b.label, value: b.value }));
    const hasScoreData = renderDonutChart('scoreChart', scoreItems);
    scoreEmpty.style.display = hasScoreData ? 'none' : 'block';
    scoreChartEl.style.display = hasScoreData ? 'block' : 'none';
  }

  function resetCharts() {
    document.getElementById('missingChart').innerHTML = '';
    document.getElementById('scoreChart').innerHTML = '';
    document.getElementById('missingChart').style.display = 'none';
    document.getElementById('scoreChart').style.display = 'none';
    document.getElementById('missingChartEmpty').style.display = 'block';
    document.getElementById('scoreChartEmpty').style.display = 'block';
  }

  // --- Recent uploads panel ---
  async function refreshRecentUploads() {
    const body = document.getElementById('recentUploadsBody');
    if (!body) return;
    try {
      const res = await fetch('/history');
      const records = await res.json();
      if (!records || records.length === 0) {
        body.innerHTML = '<div class="placeholder-note">No history yet — this fills in as you upload and clean files.</div>';
        return;
      }
      let html = '<table class="recent-table"><thead><tr><th>File</th><th>Event</th><th>Rows</th><th>Columns</th><th>Score</th><th>Time</th></tr></thead><tbody>';
      records.slice(0, 10).forEach(r => {
        const badgeClass = r.event_type === 'clean' ? 'clean' : 'upload';
        html += `<tr>
          <td>${escapeHtml(r.filename)}</td>
          <td><span class="event-badge ${badgeClass}">${escapeHtml(r.event_type)}</span></td>
          <td>${r.rows}</td>
          <td>${r.columns}</td>
          <td>${r.quality_score}</td>
          <td>${escapeHtml(r.timestamp.replace('T', ' '))}</td>
        </tr>`;
      });
      html += '</tbody></table>';
      body.innerHTML = html;
    } catch (err) {
      body.innerHTML = '<div class="placeholder-note">Could not load history.</div>';
    }
  }

  const ROWS_PER_PAGE = 25;
  let previewState = {
    columns: [], entries: [], emailColumn: null, phoneColumn: null,
    page: 1, sortCol: -1, sortDir: 'asc', searchTerm: '',
  };

  function updatePreview(preview) {
    const heading = document.getElementById('previewHeading');
    const toolbar = document.getElementById('previewToolbar');
    const searchInput = document.getElementById('previewSearch');

    if (!preview || !preview.rows || preview.rows.length === 0) {
      previewState = { columns: [], entries: [], emailColumn: null, phoneColumn: null, page: 1, sortCol: -1, sortDir: 'asc', searchTerm: '' };
      document.getElementById('previewWrap').innerHTML = '<div class="preview-empty">No rows to display.</div>';
      document.getElementById('previewPagination').innerHTML = '';
      document.getElementById('previewLegend').style.display = 'none';
      if (toolbar) toolbar.style.display = 'none';
      if (heading) heading.textContent = 'Data Preview';
      return;
    }

    const rowFlags = preview.row_flags || [];
    previewState = {
      columns: preview.columns,
      entries: preview.rows.map((row, i) => ({ row, flags: rowFlags[i] || {} })),
      emailColumn: preview.email_column || null,
      phoneColumn: preview.phone_column || null,
      page: 1,
      sortCol: -1,
      sortDir: 'asc',
      searchTerm: '',
    };

    if (heading) {
      heading.textContent = preview.limited
        ? `Data Preview (showing first ${preview.shown_rows} of ${preview.total_rows} rows)`
        : `Data Preview (${preview.total_rows} rows total)`;
    }

    document.getElementById('previewLegend').style.display = 'flex';
    if (toolbar) toolbar.style.display = 'flex';
    if (searchInput) searchInput.value = '';
    renderPreviewPage();
  }

  function getFilteredSortedEntries() {
    const { columns, entries, sortCol, sortDir, searchTerm } = previewState;
    let result = entries;

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(e => e.row.some(cell => String(cell).toLowerCase().includes(term)));
    }

    if (sortCol >= 0) {
      result = [...result].sort((a, b) => {
        const valA = a.row[sortCol];
        const valB = b.row[sortCol];
        const numA = parseFloat(valA);
        const numB = parseFloat(valB);
        let cmp;
        if (!isNaN(numA) && !isNaN(numB) && valA !== '' && valB !== '') {
          cmp = numA - numB;
        } else {
          cmp = String(valA).localeCompare(String(valB));
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }

    return result;
  }

  function renderPreviewPage() {
    const wrap = document.getElementById('previewWrap');
    const pager = document.getElementById('previewPagination');
    const { columns, emailColumn, phoneColumn, page, sortCol, sortDir } = previewState;

    const filteredEntries = getFilteredSortedEntries();
    const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ROWS_PER_PAGE));
    const safePage = Math.min(Math.max(1, page), totalPages);
    previewState.page = safePage;

    const start = (safePage - 1) * ROWS_PER_PAGE;
    const pageEntries = filteredEntries.slice(start, start + ROWS_PER_PAGE);

    let html = '<table class="preview-table"><thead><tr>';
    columns.forEach((col, colIdx) => {
      let arrow = '';
      if (sortCol === colIdx) arrow = `<span class="sort-arrow">${sortDir === 'asc' ? '▲' : '▼'}</span>`;
      html += `<th data-col-idx="${colIdx}">${escapeHtml(col)}${arrow}</th>`;
    });
    html += '</tr></thead><tbody>';

    if (pageEntries.length === 0) {
      html += `<tr><td colspan="${columns.length}" class="preview-empty">No rows match your search.</td></tr>`;
    }

    pageEntries.forEach(({ row, flags }) => {
      const rowClass = flags.duplicate ? ' class="row-duplicate"' : '';
      html += `<tr${rowClass}>`;
      row.forEach((cell, j) => {
        const colName = columns[j];
        const cellClasses = [];
        if (flags.missing_cols && flags.missing_cols.includes(colName)) cellClasses.push('cell-missing');
        if (colName === emailColumn && flags.invalid_email) cellClasses.push('cell-invalid');
        if (colName === phoneColumn && flags.invalid_phone) cellClasses.push('cell-invalid');
        const classAttr = cellClasses.length ? ` class="${cellClasses.join(' ')}"` : '';
        const displayValue = cell === '' ? '<span class="empty-tag">empty</span>' : escapeHtml(cell);
        html += `<td${classAttr}>${displayValue}</td>`;
      });
      html += '</tr>';
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;

    wrap.querySelectorAll('th[data-col-idx]').forEach(th => {
      th.addEventListener('click', () => {
        const idx = parseInt(th.dataset.colIdx, 10);
        if (previewState.sortCol === idx) {
          previewState.sortDir = previewState.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          previewState.sortCol = idx;
          previewState.sortDir = 'asc';
        }
        previewState.page = 1;
        renderPreviewPage();
      });
    });

    if (filteredEntries.length <= ROWS_PER_PAGE) {
      pager.innerHTML = '';
      return;
    }

    const startRow = start + 1;
    const endRow = Math.min(start + ROWS_PER_PAGE, filteredEntries.length);

    pager.innerHTML = `
      <span class="page-info">Rows ${startRow}&ndash;${endRow} of ${filteredEntries.length}</span>
      <div class="page-controls">
        <button class="page-btn" id="pagePrev" ${safePage === 1 ? 'disabled' : ''}>&larr; Prev</button>
        <span class="page-current">Page ${safePage} of ${totalPages}</span>
        <button class="page-btn" id="pageNext" ${safePage === totalPages ? 'disabled' : ''}>Next &rarr;</button>
      </div>
    `;

    const prevBtn = document.getElementById('pagePrev');
    const nextBtn = document.getElementById('pageNext');
    if (prevBtn) prevBtn.addEventListener('click', () => { previewState.page -= 1; renderPreviewPage(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { previewState.page += 1; renderPreviewPage(); });
  }

  const previewSearchInput = document.getElementById('previewSearch');
  if (previewSearchInput) {
    previewSearchInput.addEventListener('input', (e) => {
      previewState.searchTerm = e.target.value;
      previewState.page = 1;
      renderPreviewPage();
    });
  }

  function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value;
    return div.innerHTML;
  }

  function resetUI() {
    fileInput.value = '';
    fileNameEl.textContent = 'No file selected';
    btnClean.disabled = true;
    btnExport.disabled = true;
    btnReport.disabled = true;
    updateScore(null);
    resetCharts();
    setStep(1);

    document.getElementById('metaEmpty').style.display = 'block';
    document.getElementById('metaRows').style.display = 'none';
    document.getElementById('missingCount').textContent = '—';
    document.getElementById('dupCount').textContent = '—';
    document.getElementById('emailCount').textContent = '—';
    document.getElementById('emailColHint').textContent = '';
    document.getElementById('phoneCount').textContent = '—';
    document.getElementById('phoneColHint').textContent = '';
    document.getElementById('metaEmailCol').textContent = '—';
    document.getElementById('metaPhoneCol').textContent = '—';

    const heading = document.getElementById('previewHeading');
    const toolbar = document.getElementById('previewToolbar');
    if (heading) heading.textContent = 'Data Preview';
    if (toolbar) toolbar.style.display = 'none';
    document.getElementById('previewWrap').innerHTML = '<div class="preview-empty">Upload a file to preview its contents here.</div>';
    document.getElementById('previewPagination').innerHTML = '';
    document.getElementById('previewLegend').style.display = 'none';
    previewState = { columns: [], entries: [], emailColumn: null, phoneColumn: null, page: 1, sortCol: -1, sortDir: 'asc', searchTerm: '' };
    setStatus('');
  }

  btnUpload.addEventListener('click', async () => {
    const file = fileInput.files[0];
    if (!file) {
      setStatus('Please choose a CSV or Excel file first.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setBusy(btnUpload, true);
    setStatus('Uploading and analyzing…');

    try {
      const res = await fetch('/upload', { method: 'POST', body: formData });
      const data = await res.json();

      if (!res.ok) {
        setStatus(data.error || 'Upload failed.', 'error');
        return;
      }

      updateMetadata(data.metadata, data.filename, data.file_size_kb, false);
      updateScore(data.quality_score);
      updatePreview(data.preview);
      btnClean.disabled = false;
      btnExport.disabled = false;
      btnReport.disabled = false;
      setStep(2);
      setStatus(`Loaded "${data.filename}" successfully.`, 'ok');
      refreshRecentUploads();
    } catch (err) {
      setStatus('Something went wrong while uploading.', 'error');
    } finally {
      setBusy(btnUpload, false, '<span class="ico">📤</span>Upload File');
    }
  });

  btnClean.addEventListener('click', async () => {
    setBusy(btnClean, true);
    setStatus('Cleaning data…');

    try {
      const res = await fetch('/clean', { method: 'POST' });
      const data = await res.json();

      if (!res.ok) {
        setStatus(data.error || 'Cleaning failed.', 'error');
        return;
      }

      const filenameEl = document.getElementById('metaFilename');
      updateMetadata(data.metadata, filenameEl.textContent, null, true);
      updateScore(data.quality_score);
      updatePreview(data.preview);
      setStep(3);
      setStatus('Data cleaned: duplicates removed and missing values filled.', 'ok');
      refreshRecentUploads();
    } catch (err) {
      setStatus('Something went wrong while cleaning.', 'error');
    } finally {
      setBusy(btnClean, false, '<span class="ico">🧹</span>Clean Data');
    }
  });

  btnExport.addEventListener('click', () => {
    setStatus('Preparing your Excel file…');
    setStep(4);
    window.location.href = '/export';
    setTimeout(() => setStatus('Export started — check your downloads.', 'ok'), 600);
  });

  btnReport.addEventListener('click', () => {
    setStatus('Generating your PDF report…');
    window.location.href = '/report';
    setTimeout(() => setStatus('Report download started — check your downloads.', 'ok'), 600);
  });

  btnReset.addEventListener('click', async () => {
    setBusy(btnReset, true);
    try {
      await fetch('/reset', { method: 'POST' });
    } catch (err) {
      // even if the server call fails, still reset the UI
    } finally {
      resetUI();
      setBusy(btnReset, false, '<span class="ico">♻️</span>Reset');
    }
  });

  refreshRecentUploads();

});
