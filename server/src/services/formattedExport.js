import { validReportingWeek } from './reportingWeek.js';

const moneyFormat = '"$"#,##0.00';
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nameOf = (payment) => payment.membership?.user?.name || '(Unknown member)';
const memberId = (payment) => String(payment.membership?._id || payment._id);
const reportingMonth = (payment) => payment.reportingMonth || payment.date.toISOString().slice(0, 7);

function sum(left, right) {
  const result = left + right;
  if (!Number.isSafeInteger(right) || right < 0 || !Number.isSafeInteger(result)) {
    throw new Error('Payment total exceeds the supported amount');
  }
  return result;
}

function mondayStarts(year) {
  const date = new Date(`${year}-01-01T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7));
  const result = [];
  while (date.getUTCFullYear() === Number(year)) {
    result.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 7);
  }
  return result;
}

function details(workbook, name, payments, category, year, methodLabels) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2 }] });
  sheet.addRow([`${category} — ${year}`]).font = { bold: true };
  sheet.addRow(['Member', 'Payment date', 'Reporting month', 'Week starting Monday', 'Amount', 'Method', 'Reference', 'Memo']).font = { bold: true };
  sheet.columns = [{ width: 26 }, { width: 16 }, { width: 18 }, { width: 22 }, { width: 14 }, { width: 14 }, { width: 20 }, { width: 30 }];
  let total = 0;
  for (const payment of payments) {
    total = sum(total, payment.amountCents);
    const row = sheet.addRow([
      nameOf(payment), payment.date, reportingMonth(payment), payment.reportingWeek || '',
      payment.amountCents / 100, methodLabels[payment.method] || payment.method || '', payment.reference || '', payment.memo || '',
    ]);
    row.getCell(2).numFmt = 'yyyy-mm-dd';
    row.getCell(5).numFmt = moneyFormat;
  }
  const totalRow = sheet.addRow(['TOTAL', '', '', '', total / 100]);
  totalRow.font = { bold: true };
  totalRow.getCell(5).numFmt = moneyFormat;
}

export function addFormattedExport(workbook, ledger, { format, category, year, methodLabels }) {
  const eligible = ledger.filter((payment) => !payment.voided && payment.category === category);
  if (format === 'one-time') {
    const selected = eligible.filter((payment) => reportingMonth(payment).startsWith(`${year}-`));
    details(workbook, 'One-time', selected, category, year, methodLabels);
    return;
  }

  const periods = format === 'monthly' ? months : mondayStarts(year);
  const assigned = [];
  const missing = [];
  for (const payment of eligible) {
    if (format === 'monthly') {
      if (reportingMonth(payment).startsWith(`${year}-`)) assigned.push(payment);
    } else if (payment.reportingWeek) {
      if (!validReportingWeek(payment.reportingWeek)) throw new Error('A payment has an invalid reporting week');
      if (payment.reportingWeek.startsWith(`${year}-`)) assigned.push(payment);
    } else if (reportingMonth(payment).startsWith(`${year}-`)) {
      missing.push(payment);
    }
  }
  const sheet = workbook.addWorksheet(format === 'monthly' ? 'Monthly' : 'Weekly', { views: [{ state: 'frozen', xSplit: 1, ySplit: 2 }] });
  sheet.addRow([`${category} — ${year}${format === 'weekly' ? ' · weeks starting Monday' : ''}`]).font = { bold: true };
  sheet.addRow(['Member', ...periods, 'Total']).font = { bold: true };
  sheet.columns = [{ width: 26 }, ...periods.map(() => ({ width: format === 'weekly' ? 14 : 12 })), { width: 15 }];
  const members = new Map();
  for (const payment of assigned) {
    const id = memberId(payment);
    if (!members.has(id)) members.set(id, { name: nameOf(payment), amounts: Array(periods.length).fill(0) });
    const period = format === 'monthly' ? Number(reportingMonth(payment).slice(5, 7)) - 1 : periods.indexOf(payment.reportingWeek);
    if (period < 0 || period >= periods.length) throw new Error('A payment has an invalid reporting period');
    const member = members.get(id);
    member.amounts[period] = sum(member.amounts[period], payment.amountCents);
  }
  const totals = Array(periods.length).fill(0);
  for (const member of [...members.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    let total = 0;
    member.amounts.forEach((value, index) => {
      totals[index] = sum(totals[index], value);
      total = sum(total, value);
    });
    const row = sheet.addRow([member.name, ...member.amounts.map((value) => value ? value / 100 : null), total / 100]);
    row.eachCell((cell, index) => { if (index > 1) cell.numFmt = moneyFormat; });
  }
  const grandTotal = totals.reduce(sum, 0);
  const row = sheet.addRow(['TOTAL', ...totals.map((value) => value / 100), grandTotal / 100]);
  row.font = { bold: true };
  row.eachCell((cell, index) => { if (index > 1) cell.numFmt = moneyFormat; });
  details(workbook, 'Payment details', assigned, category, year, methodLabels);
  if (format === 'weekly') details(workbook, 'Week not recorded', missing, category, year, methodLabels);
}
