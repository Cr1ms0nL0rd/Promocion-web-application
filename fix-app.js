const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, 'app.js');
let content = fs.readFileSync(appJsPath, 'utf8');

// The DB object is from lines ~60 to ~691
// We just need to globally replace 'supabase.from' with 'supabaseClient.from'
// and 'supabase.channel' with 'supabaseClient.channel'
content = content.replace(/supabase\.from/g, 'supabaseClient.from');
content = content.replace(/supabase\.channel/g, 'supabaseClient.channel');

fs.writeFileSync(appJsPath, content, 'utf8');
console.log('Fixed supabase reference in app.js');
