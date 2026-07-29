const fs = require('fs');
const path = require('path');

const query = process.argv[2];
const isReg = process.argv[3] === 'true';

if (!query) {
  console.log("Usage: node search_app.js <query> [isRegex]");
  process.exit(1);
}

const appJsPath = path.join(__dirname, 'app.js');
const lines = fs.readFileSync(appJsPath, 'utf8').split('\n');

const regex = isReg ? new RegExp(query, 'i') : null;

lines.forEach((line, index) => {
  const match = isReg ? regex.test(line) : line.toLowerCase().includes(query.toLowerCase());
  if (match) {
    console.log(`${index + 1}: ${line.trim()}`);
  }
});
