const fs = require("fs");
fs.writeFileSync(
  "android/local.properties",
  "sdk.dir=C:\\\\Users\\\\USER\\\\AppData\\\\Local\\\\Android\\\\Sdk"
);
console.log("✅ android/local.properties created");