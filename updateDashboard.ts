import * as fs from 'fs';

let content = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');
content = content.replace(/filteredEmployees/g, 'employees');
fs.writeFileSync('src/pages/Dashboard.tsx', content);
console.log('done replacing');
