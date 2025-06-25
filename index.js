#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const https = require('https');
const { URL } = require('url');
const { execSync } = require('child_process');

// URL patterns
const chromeURLPattern = /^https?:\/\/(?:chrome\.google\.com\/webstore|chromewebstore\.google\.com)\/.+?\/([a-z]{32})(?=[\/#?]|$)/;
const microsoftURLPattern = /^https?:\/\/microsoftedge\.microsoft\.com\/addons\/.+?\/([a-z]{32})(?=[\/#?]|$)/;
const operaURLPattern = /^https?:\/\/addons\.opera\.com\/.*?extensions\/(?:details|download)\/([^\/?#]+)/i;
const amoURLPattern = /^https?:\/\/((?:reviewers\.)?(?:addons\.mozilla\.org|addons(?:-dev)?\.allizom\.org))\/.*?(?:addon|review)\/([^"<>"'?#]+)/;
const atnURLPattern = /^https?:\/\/((?:addons|addons-stage)\.thunderbird\.net)\/.*?\/addon\/([^/?#]+)/;

// Default Chrome version and architecture
const DEFAULT_VERSION = (() => {
  try {
    let chromeVersion;
    if (process.platform === 'darwin') {
      // macOS
      chromeVersion = execSync('/Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --version', { shell: true }).toString();
    } else if (process.platform === 'win32') {
      // Windows
      chromeVersion = execSync('reg query "HKLM\\Software\\Google\\Chrome\\BLBeacon" /v version', { encoding: 'utf8' });
      chromeVersion = chromeVersion.match(/version\s+REG_SZ\s+([\d\.]+)/i)[1];
    } else {
      // Linux
      chromeVersion = execSync('google-chrome --version', { encoding: 'utf8' }).toString();
    }
    const match = chromeVersion.match(/[\d.]+/);
    return match ? match[0] : "120.0.6099.224";
  } catch (error) {
    return "120.0.6099.224"; // Fallback version
  }
})();

// Get system architecture
const DEFAULT_NACL_ARCH = (() => {
  const arch = process.arch;
  switch (arch) {
    case 'x64': return 'x86-64';
    case 'ia32': return 'x86-32';
    default: return 'arm'; // Fallback to arm as default
  }
})();

function sanitizeFileName(name) {
  return name
    .replace(/[&\/\\#,+()$~%.'":*?<>|{}\s\u0400-\u04FF]/g, "-")
    .replace(/-*$/g, "")
    .replace(/-+/g, "-");
}

function extractExtensionId(url) {
  let result = chromeURLPattern.exec(url);
  if (result) return { id: result[1], store: 'chrome' };
  
  result = microsoftURLPattern.exec(url);
  if (result) return { id: result[1], store: 'edge' };
  
  result = operaURLPattern.exec(url);
  if (result) return { id: result[1], store: 'opera' };
  
  result = amoURLPattern.exec(url);
  if (result) return { id: result[2], store: 'firefox', domain: result[1] };
  
  result = atnURLPattern.exec(url);
  if (result) return { id: result[2], store: 'thunderbird', domain: result[1] };
  
  return null;
}

function getPlatformId() {
  const platform = process.platform;
  if (platform === 'darwin') return 3; // Mac
  if (platform === 'win32') return 5; // Windows
  if (platform === 'android') return 7; // Android (unlikely in Node.js)
  return 2; // Linux (default)
}

function getXpiUrl(domain, addonSlug, isThunderbird = false) {
  const platformId = getPlatformId();
  const browser = isThunderbird ? 'thunderbird' : 'firefox';
  
  let url = `https://${domain}/${browser}/downloads/latest/`;
  url += addonSlug;
  url += `/platform:${platformId}`;
  url += '/';
  url += addonSlug + '.xpi';
  return url;
}

function convertCrxToZip(crxBuffer) {
  const buf = new Uint8Array(crxBuffer);
  let publicKeyLength, signatureLength, header, zipStartOffset;
  
  if (buf[4] === 2) {
    header = 16;
    publicKeyLength = buf[8] + (buf[9] << 8) + (buf[10] << 16) + (buf[11] << 24);
    signatureLength = buf[12] + (buf[13] << 8) + (buf[14] << 16) + (buf[15] << 24);
    zipStartOffset = header + publicKeyLength + signatureLength;
  } else {
    publicKeyLength = buf[8] + (buf[9] << 8) + (buf[10] << 16) + ((buf[11] << 24) >>> 0);
    zipStartOffset = 12 + publicKeyLength;
  }

  return crxBuffer.slice(zipStartOffset);
}

function downloadFile(url, callback) {
  const urlObj = new URL(url);
  const options = {
    hostname: urlObj.hostname,
    port: urlObj.port || 443,
    path: urlObj.pathname + urlObj.search,
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  };

  const req = https.request(options, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      // Follow redirect
      downloadFile(res.headers.location, callback);
      return;
    }

    if (res.statusCode !== 200) {
      callback(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`), null);
      return;
    }

    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => {
      const buffer = Buffer.concat(chunks);
      callback(null, buffer);
    });
  });

  req.on('error', (err) => callback(err, null));
  req.end();
}

function downloadExtension(url, asZip = false, outputDir = '.', customName = null) {
  const extensionInfo = extractExtensionId(url);
  
  if (!extensionInfo) {
    console.error('Error: Invalid extension URL. Please provide a valid extension store URL.');
    process.exit(1);
  }

  let downloadUrl;
  let fileName = customName || extensionInfo.id;
  let fileExtension;

  switch (extensionInfo.store) {
    case 'chrome':
      downloadUrl = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${DEFAULT_VERSION}&acceptformat=crx2,crx3&x=id%3D${extensionInfo.id}%26uc&nacl_arch=${DEFAULT_NACL_ARCH}`;
      fileExtension = asZip ? '.zip' : '.crx';
      break;

    case 'edge':
      downloadUrl = `https://edge.microsoft.com/extensionwebstorebase/v1/crx?response=redirect&prod=chromiumcrx&prodchannel=&x=id%3D${extensionInfo.id}%26installsource%3Dondemand%26uc`;
      fileExtension = asZip ? '.zip' : '.crx';
      break;

    case 'opera':
      downloadUrl = `https://addons.opera.com/extensions/download/${extensionInfo.id}/`;
      fileExtension = asZip ? '.zip' : '.nex'; // Opera's extension format
      break;

    case 'firefox':
      downloadUrl = getXpiUrl(extensionInfo.domain, extensionInfo.id);
      fileExtension = asZip ? '.zip' : '.xpi'; // Firefox extension format
      break;

    case 'thunderbird':
      downloadUrl = getXpiUrl(extensionInfo.domain, extensionInfo.id, true);
      fileExtension = asZip ? '.zip' : '.xpi'; // Thunderbird extension format
      break;

    default:
      console.error('Error: Unsupported extension store.');
      process.exit(1);
  }

  fileName = sanitizeFileName(fileName) + fileExtension;
  const outputPath = path.join(outputDir, fileName);

  console.log(`Downloading ${extensionInfo.store.toUpperCase()} extension: ${extensionInfo.id}`);
  console.log(`Output: ${outputPath}`);

  downloadFile(downloadUrl, (error, buffer) => {
    if (error) {
      console.error('Download failed:', error.message);
      process.exit(1);
    }

    let outputBuffer = buffer;

    // Convert to ZIP if requested and applicable
    if (asZip && (extensionInfo.store === 'chrome' || extensionInfo.store === 'edge')) {
      try {
        outputBuffer = convertCrxToZip(buffer);
      } catch (err) {
        console.error('Failed to convert CRX to ZIP:', err.message);
        process.exit(1);
      }
    }

    // Ensure output directory exists
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Write file
    fs.writeFileSync(outputPath, outputBuffer);
    console.log(`✓ Successfully downloaded: ${outputPath}`);
  });
}

function showHelp() {
  console.log(`
Extension Downloader - Download extensions from multiple browser stores

Supported stores:
  - Chrome Web Store (chrome.google.com/webstore, chromewebstore.google.com)
  - Microsoft Edge Add-ons (microsoftedge.microsoft.com/addons)
  - Opera Add-ons (addons.opera.com)
  - Firefox Add-ons (addons.mozilla.org)
  - Thunderbird Add-ons (addons.thunderbird.net)

Usage:
  crxdl <extension-url> [options]

Options:
  --zip                   Convert to ZIP format (default: native format)
  -o, --output <dir>      Output directory (default: current directory)
  -n, --name <name>       Custom filename (without extension)
  -h, --help             Show this help message

Native formats:
  - Chrome/Edge: CRX format
  - Opera: NEX format
  - Firefox/Thunderbird: XPI format

Examples:
  crxdl "https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456"
  crxdl "https://addons.opera.com/extensions/details/extension-name" --zip
  crxdl "https://addons.mozilla.org/firefox/addon/extension-name/" --zip
  crxdl "https://addons.thunderbird.net/thunderbird/addon/extension-name/" -o downloads
`);
}

function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    showHelp();
    return;
  }

  const url = args[0];
  let asZip = false;
  let outputDir = '.';
  let customName = null;

  // Parse arguments
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '--zip') {
      asZip = true;
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputDir = args[++i];
    } else if ((arg === '-n' || arg === '--name') && i + 1 < args.length) {
      customName = args[++i];
    }
  }

  downloadExtension(url, asZip, outputDir, customName);
}

if (require.main === module) {
  main();
}

module.exports = { downloadExtension, extractExtensionId };