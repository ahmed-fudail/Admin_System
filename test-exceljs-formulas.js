const ExcelJS = require('exceljs');

async function run() {
const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet('My Sheet');

sheet.getCell('A1').value = 10;
sheet.getCell('A2').value = 20;
sheet.getCell('A3').value = 5;

sheet.getCell('A5').value = { formula: 'SUM(A1:A3)' };

sheet.eachRow((row) => {
  row.eachCell((cell) => {
    console.log(cell.address, cell.type, typeof cell.formula, cell.formula);
  });
});
}
run();
