import jsPDF from "jspdf";

function plainText(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "number") {
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(2);
  }
  return String(value);
}

function wrap(text, maxLength = 92) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function label(value) {
  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function downloadPdfReport(runs, filename = "FTM_report.pdf", runScreenshots = []) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const contentWidth = pageWidth - 2 * margin;
  let y = 10;

  runs.forEach((run, index) => {
    const meta = run.run_meta || {};
    const screenshotBase64 = runScreenshots[index];

    // Check if we need a new page - more aggressive checking for 2-page limit
    if (y > pageHeight - 200) {
      doc.addPage();
      y = 10;
    }

    // Compact run header
    doc.setFillColor(15, 37, 56);
    doc.rect(margin, y - 5, contentWidth, 8, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.text(
      `RUN ${index + 1} | ${plainText(run.station || "Station")} | UNIT ${plainText(run.unit_id ?? "-")}`,
      margin + 3,
      y
    );
    y += 10;

    // Screenshot - maintain aspect ratio
    if (screenshotBase64) {
      try {
        const imgWidth = contentWidth;
        const imgProps = doc.getImageProperties(screenshotBase64);
        const imgHeight = (imgProps.height * imgWidth) / imgProps.width;
        doc.addImage(screenshotBase64, "PNG", margin, y, imgWidth, imgHeight);
        y += imgHeight + 5;
      } catch (err) {
        console.error("Failed to add screenshot to PDF:", err);
      }
    }

    // Force page break after screenshot to ensure 2 pages
    doc.addPage();
    y = 20;

    // Compact run details - inline format
    doc.setFontSize(7);
    doc.setTextColor(15, 37, 56);
    const details = [
      `Date: ${plainText(meta.run_date)}`,
      `Time: ${plainText(meta.run_time)}`,
      `Load: ${plainText(meta.load_mw)} MW`,
      `Coal: ${plainText(meta.total_coal_flow_tph)} tph`,
      `Air: ${plainText(meta.total_air_flow_tph)} tph`,
      `Mills: ${plainText(meta.coal_mill_params?.length || 0)}`,
    ].join("  |  ");
    doc.text(details, margin, y);
    y += 8;

    // Notes - single line if present
    if (run.notes) {
      doc.setFontSize(6);
      doc.setTextColor(56, 82, 92);
      doc.text(`Notes: ${run.notes.substring(0, 100)}${run.notes.length > 100 ? "..." : ""}`, margin, y);
      y += 6;
    }

    // Elevation profile - compact table without detailed values
    const profile = run.elevation_profile || {};
    const profileRows = profile.rows || [];
    if (profileRows.length) {
      y += 3;
      doc.setFontSize(7);
      doc.setTextColor(15, 37, 56);
      doc.text("ELEVATION PROFILE", margin, y);
      y += 5;

      // Compact table
      doc.setFillColor(224, 237, 240);
      doc.rect(margin, y - 3, contentWidth, 5, "F");
      doc.setFontSize(6);
      doc.setTextColor(15, 37, 56);
      doc.text("ELEV", margin + 2, y);
      doc.text("AVG", margin + 30, y);
      doc.text("TILT", margin + 60, y);
      y += 6;

      profileRows.forEach((row) => {
        doc.setTextColor(31, 46, 46);
        doc.text(`${plainText(row.elevation_m)}m`, margin + 2, y);
        doc.text(plainText(row.average), margin + 30, y);
        doc.text(`${plainText(row.burner_tilt_deg)}°`, margin + 60, y);
        y += 5;
      });
      y += 3;
    }

    // Combined boiler params and flue gas temps - very compact
    const allParams = {
      ...Object.fromEntries(
        Object.entries(run.boiler_params || {}).filter(([, v]) => v !== null && v !== undefined && v !== "")
      ),
      ...Object.fromEntries(
        Object.entries(run.flue_gas_temps || {}).filter(([, v]) => v !== null && v !== undefined && v !== "")
      ),
    };
    const paramEntries = Object.entries(allParams);
    if (paramEntries.length) {
      y += 3;
      doc.setFontSize(7);
      doc.setTextColor(15, 37, 56);
      doc.text("PARAMETERS", margin, y);
      y += 5;

      doc.setFontSize(6);
      let line = "";
      paramEntries.forEach(([name, value]) => {
        const item = `${label(name)}: ${plainText(value)}`;
        if (line.length + item.length > 100) {
          doc.text(line, margin, y);
          y += 4;
          line = item;
        } else {
          line += (line ? "  |  " : "") + item;
        }
      });
      if (line) {
        doc.text(line, margin, y);
        y += 4;
      }
      y += 3;
    }

    // Coal mill params - extremely compact summary
    if (Array.isArray(run.coal_mill_params) && run.coal_mill_params.length) {
      y += 3;
      doc.setFontSize(7);
      doc.setTextColor(15, 37, 56);
      doc.text("COAL MILLS", margin, y);
      y += 5;

      doc.setFontSize(6);
      doc.setTextColor(31, 46, 46);
      run.coal_mill_params.forEach((mill) => {
        const keyParams = Object.entries(mill)
          .filter(([k, v]) => k !== "mill" && v !== null && v !== undefined && v !== "")
          .slice(0, 3)
          .map(([k, v]) => `${label(k)}: ${plainText(v)}`)
          .join(", ");
        doc.text(`Mill ${plainText(mill.mill)}: ${keyParams}`, margin, y);
        y += 4;
      });
      y += 3;
    }

    y += 8; // Space between runs
  });

  // Footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(200, 210, 215);
    doc.line(margin, pageHeight - 20, pageWidth - margin, pageHeight - 20);
    doc.setTextColor(107, 120, 128);
    doc.setFontSize(7);
    doc.text("Furnace Flame Temperature Mapping", margin, pageHeight - 12);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin - 30, pageHeight - 12);
  }

  doc.save(filename);
}
