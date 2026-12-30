// Puppeteer keeps its Chrome inside the functions folder, so the copy downloaded during
// Cloud Functions' build is deployed with the code (the default cache folder is not).
const { join } = require("path");
module.exports = { cacheDirectory: join(__dirname, ".cache", "puppeteer") };
