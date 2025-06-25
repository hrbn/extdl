#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const https = require('https');
const { URL } = require('url');
const { execSync } = require('child_process');

// Configuration constants
const BROWSER_STORES = {
  CHROME: 'chrome',
  EDGE: 'edge', 
  OPERA: 'opera',
  FIREFOX: 'firefox',
  THUNDERBIRD: 'thunderbird'
};

const FILE_EXTENSIONS = {
  [BROWSER_STORES.CHROME]: { native: '.crx', zip: '.zip' },
  [BROWSER_STORES.EDGE]: { native: '.crx', zip: '.zip' },
  [BROWSER_STORES.OPERA]: { native: '.nex', zip: '.zip' },
  [BROWSER_STORES.FIREFOX]: { native: '.xpi', zip: '.zip' },
  [BROWSER_STORES.THUNDERBIRD]: { native: '.xpi', zip: '.zip' }
};

const URL_PATTERNS = {
  [BROWSER_STORES.CHROME]: /^https?:\/\/(?:chrome\.google\.com\/webstore|chromewebstore\.google\.com)\/.+?\/([a-z]{32})(?=[\/#?]|$)/,
  [BROWSER_STORES.EDGE]: /^https?:\/\/microsoftedge\.microsoft\.com\/addons\/.+?\/([a-z]{32})(?=[\/#?]|$)/,
  [BROWSER_STORES.OPERA]: /^https?:\/\/addons\.opera\.com\/.*?extensions\/(?:details|download)\/([^\/?#]+)/i,
  [BROWSER_STORES.FIREFOX]: /^https?:\/\/((?:reviewers\.)?(?:addons\.mozilla\.org|addons(?:-dev)?\.allizom\.org))\/.*?(?:addon|review)\/([^"<>"'?#]+)/,
  [BROWSER_STORES.THUNDERBIRD]: /^https?:\/\/((?:addons|addons-stage)\.thunderbird\.net)\/.*?\/addon\/([^/?#]+)/
};

const DOWNLOAD_URLS = {
  [BROWSER_STORES.CHROME]: (extensionId, chromeVersion, architecture) => 
    `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${chromeVersion}&acceptformat=crx2,crx3&x=id%3D${extensionId}%26uc&nacl_arch=${architecture}`,
  [BROWSER_STORES.EDGE]: (extensionId) => 
    `https://edge.microsoft.com/extensionwebstorebase/v1/crx?response=redirect&prod=chromiumcrx&prodchannel=&x=id%3D${extensionId}%26installsource%3Dondemand%26uc`,
  [BROWSER_STORES.OPERA]: (extensionId) => 
    `https://addons.opera.com/extensions/download/${extensionId}/`
};

const HTTP_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const FALLBACK_CHROME_VERSION = "120.0.6099.224";

/**
 * Gets the installed Chrome version on the system
 * @returns {string} Chrome version or fallback version
 */
function detectChromeVersion() {
  try {
    let chromeVersionOutput;
    
    if (process.platform === 'darwin') {
      chromeVersionOutput = execSync('/Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --version', { shell: true }).toString();
    } else if (process.platform === 'win32') {
      chromeVersionOutput = execSync('reg query "HKLM\\Software\\Google\\Chrome\\BLBeacon" /v version', { encoding: 'utf8' });
      const versionMatch = chromeVersionOutput.match(/version\s+REG_SZ\s+([\d\.]+)/i);
      return versionMatch ? versionMatch[1] : FALLBACK_CHROME_VERSION;
    } else {
      chromeVersionOutput = execSync('google-chrome --version', { encoding: 'utf8' }).toString();
    }
    
    const versionMatch = chromeVersionOutput.match(/[\d.]+/);
    return versionMatch ? versionMatch[0] : FALLBACK_CHROME_VERSION;
  } catch (error) {
    return FALLBACK_CHROME_VERSION;
  }
}

/**
 * Gets the system architecture for Chrome extensions
 * @returns {string} Architecture string
 */
function getSystemArchitecture() {
  const architectureMap = {
    'x64': 'x86-64',
    'ia32': 'x86-32'
  };
  
  return architectureMap[process.arch] || 'arm';
}

/**
 * Gets platform ID for browser compatibility
 * @returns {number} Platform ID
 */
function getPlatformIdentifier() {
  const platformMap = {
    'darwin': 3,  // Mac
    'win32': 5,   // Windows
    'android': 7  // Android (unlikely in Node.js)
  };
  
  return platformMap[process.platform] || 2; // Linux (default)
}

/**
 * Sanitizes filename by removing invalid characters
 * @param {string} filename - Original filename
 * @returns {string} Sanitized filename
 */
function sanitizeFilename(filename) {
  return filename
    .replace(/[&\/\\#,+()$~%.'":*?<>|{}\s\u0400-\u04FF]/g, "-")
    .replace(/-*$/g, "")
    .replace(/-+/g, "-");
}

/**
 * Extracts extension information from URL
 * @param {string} extensionUrl - Extension store URL
 * @returns {Object|null} Extension info with id, store, and optional domain
 */
function parseExtensionUrl(extensionUrl) {
  for (const [store, pattern] of Object.entries(URL_PATTERNS)) {
    const match = pattern.exec(extensionUrl);
    if (match) {
      const result = { id: match[match.length - 1], store };
      
      // Add domain for Firefox/Thunderbird (needed for XPI parsing)
      if ((store === BROWSER_STORES.FIREFOX || store === BROWSER_STORES.THUNDERBIRD) && match[1]) {
        result.domain = match[1];
      }
      
      return result;
    }
  }
  
  return null;
}

/**
 * Downloads file from URL with redirect handling
 * @param {string} downloadUrl - URL to download from
 * @returns {Promise<Buffer>} Downloaded file buffer
 */
function downloadFileBuffer(downloadUrl) {
  return new Promise((resolve, reject) => {
    const urlObject = new URL(downloadUrl);
    const requestOptions = {
      hostname: urlObject.hostname,
      port: urlObject.port || 443,
      path: urlObject.pathname + urlObject.search,
      method: 'GET',
      headers: { 'User-Agent': HTTP_USER_AGENT }
    };

    const request = https.request(requestOptions, (response) => {
      // Handle redirects
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        return downloadFileBuffer(response.headers.location).then(resolve).catch(reject);
      }

      if (response.statusCode !== 200) {
        return reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
      }

      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks)));
    });

    request.on('error', reject);
    request.end();
  });
}

/**
 * Fetches XPI download URL from Firefox/Thunderbird addon page
 * @param {string} addonPageUrl - Addon page URL
 * @returns {Promise<string>} XPI download URL
 */
function extractXpiDownloadUrl(addonPageUrl) {
  return new Promise((resolve, reject) => {
    downloadFileBuffer(addonPageUrl)
      .then(buffer => {
        const htmlContent = buffer.toString('utf8');
        const xpiUrlMatches = htmlContent.match(/https?:\/\/[^"'\s]+\.xpi/gi);
        
        if (xpiUrlMatches && xpiUrlMatches.length > 0) {
          resolve(xpiUrlMatches[0]);
        } else {
          reject(new Error('No XPI download URL found on the page'));
        }
      })
      .catch(reject);
  });
}

/**
 * Converts CRX file buffer to ZIP format by removing CRX headers
 * @param {Buffer} crxBuffer - CRX file buffer
 * @returns {Buffer} ZIP file buffer
 */
function convertCrxToZip(crxBuffer) {
  const buffer = new Uint8Array(crxBuffer);
  let zipStartOffset;
  
  if (buffer[4] === 2) {
    // CRX version 2
    const headerSize = 16;
    const publicKeyLength = buffer[8] + (buffer[9] << 8) + (buffer[10] << 16) + (buffer[11] << 24);
    const signatureLength = buffer[12] + (buffer[13] << 8) + (buffer[14] << 16) + (buffer[15] << 24);
    zipStartOffset = headerSize + publicKeyLength + signatureLength;
  } else {
    // CRX version 3
    const publicKeyLength = buffer[8] + (buffer[9] << 8) + (buffer[10] << 16) + ((buffer[11] << 24) >>> 0);
    zipStartOffset = 12 + publicKeyLength;
  }

  return crxBuffer.slice(zipStartOffset);
}

/**
 * Gets download URL for Chrome/Edge extensions
 * @param {Object} extensionInfo - Extension information
 * @param {string} chromeVersion - Chrome version
 * @param {string} architecture - System architecture
 * @returns {string} Download URL
 */
function buildChromiumDownloadUrl(extensionInfo, chromeVersion, architecture) {
  const urlBuilder = DOWNLOAD_URLS[extensionInfo.store];
  return urlBuilder(extensionInfo.id, chromeVersion, architecture);
}

/**
 * Creates output directory if it doesn't exist
 * @param {string} outputPath - Full output file path
 */
function ensureDirectoryExists(outputPath) {
  const directory = path.dirname(outputPath);
  if (!fs.existsSync(directory)) {
    fs.mkdirSync(directory, { recursive: true });
  }
}

/**
 * Main extension download function
 * @param {string} extensionUrl - Extension store URL
 * @param {Object} options - Download options
 */
async function downloadExtension(extensionUrl, options = {}) {
  const {
    convertToZip = false,
    outputDirectory = '.',
    customFilename = null
  } = options;

  const extensionInfo = parseExtensionUrl(extensionUrl);
  
  if (!extensionInfo) {
    throw new Error('Invalid extension URL. Please provide a valid extension store URL.');
  }

  const chromeVersion = detectChromeVersion();
  const systemArchitecture = getSystemArchitecture();
  
  let filename = customFilename || extensionInfo.id;
  const fileExtension = convertToZip 
    ? FILE_EXTENSIONS[extensionInfo.store].zip 
    : FILE_EXTENSIONS[extensionInfo.store].native;
  
  filename = sanitizeFilename(filename) + fileExtension;
  const outputPath = path.join(outputDirectory, filename);

  console.log(`Downloading ${extensionInfo.store.toUpperCase()} extension: ${extensionInfo.id}`);
  console.log(`Output: ${outputPath}`);

  try {
    let downloadUrl;
    let fileBuffer;

    switch (extensionInfo.store) {
      case BROWSER_STORES.CHROME:
        downloadUrl = buildChromiumDownloadUrl(extensionInfo, chromeVersion, systemArchitecture);
        fileBuffer = await downloadFileBuffer(downloadUrl);
        break;

      case BROWSER_STORES.EDGE:
        downloadUrl = DOWNLOAD_URLS[BROWSER_STORES.EDGE](extensionInfo.id);
        fileBuffer = await downloadFileBuffer(downloadUrl);
        break;

      case BROWSER_STORES.OPERA:
        downloadUrl = DOWNLOAD_URLS[BROWSER_STORES.OPERA](extensionInfo.id);
        fileBuffer = await downloadFileBuffer(downloadUrl);
        break;

      case BROWSER_STORES.FIREFOX:
      case BROWSER_STORES.THUNDERBIRD:
        console.log(`Fetching XPI download URL from ${extensionInfo.store.toUpperCase()} page...`);
        downloadUrl = await extractXpiDownloadUrl(extensionUrl);
        console.log(`Found XPI URL: ${downloadUrl}`);
        fileBuffer = await downloadFileBuffer(downloadUrl);
        break;

      default:
        throw new Error('Unsupported extension store.');
    }

    // Convert to ZIP if requested and applicable
    if (convertToZip && (extensionInfo.store === BROWSER_STORES.CHROME || extensionInfo.store === BROWSER_STORES.EDGE)) {
      fileBuffer = convertCrxToZip(fileBuffer);
    }

    // Ensure output directory exists and write file
    ensureDirectoryExists(outputPath);
    fs.writeFileSync(outputPath, fileBuffer);
    
    console.log(`✓ Successfully downloaded: ${outputPath}`);
    return outputPath;

  } catch (error) {
    throw new Error(`Download failed: ${error.message}`);
  }
}

/**
 * Displays help information
 */
function displayHelp() {
  console.log(`
Extension Downloader - Download extensions from multiple browser stores

Supported stores:
  - Chrome Web Store (chrome.google.com/webstore, chromewebstore.google.com)
  - Microsoft Edge Add-ons (microsoftedge.microsoft.com/addons)
  - Opera Add-ons (addons.opera.com)
  - Firefox Add-ons (addons.mozilla.org)
  - Thunderbird Add-ons (addons.thunderbird.net)

Usage:
  extdl <extension-url> [options]

Options:
  -z, --zip               Convert to ZIP format (default: native format)
  -o, --output <dir>      Output directory (default: current directory)
  -n, --name <name>       Custom filename (without extension)
  -h, --help              Show this help message

Native formats:
  - Chrome/Edge: CRX format
  - Opera: NEX format
  - Firefox/Thunderbird: XPI format

Examples:
  extdl "https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456"
  extdl "https://addons.opera.com/extensions/details/extension-name" --zip
  extdl "https://addons.mozilla.org/firefox/addon/extension-name/" --zip
  extdl "https://addons.thunderbird.net/thunderbird/addon/extension-name/" -o downloads
`);
}

/**
 * Parses command line arguments
 * @param {string[]} args - Command line arguments
 * @returns {Object} Parsed arguments
 */
function parseCommandLineArguments(args) {
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    displayHelp();
    process.exit(0);
  }

  const extensionUrl = args[0];
  const options = {
    convertToZip: false,
    outputDirectory: '.',
    customFilename: null
  };

  // Parse command line options
  for (let i = 1; i < args.length; i++) {
    const argument = args[i];
    
    if (argument === '-z' || argument === '--zip') {
      options.convertToZip = true;
    } else if ((argument === '-o' || argument === '--output') && i + 1 < args.length) {
      options.outputDirectory = args[++i];
    } else if ((argument === '-n' || argument === '--name') && i + 1 < args.length) {
      options.customFilename = args[++i];
    }
  }

  return { extensionUrl, options };
}

/**
 * Main application entry point
 */
async function main() {
  try {
    const commandLineArgs = process.argv.slice(2);
    const { extensionUrl, options } = parseCommandLineArguments(commandLineArgs);
    
    await downloadExtension(extensionUrl, options);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

// Run if this file is executed directly
if (require.main === module) {
  main();
}

module.exports = { 
  downloadExtension, 
  parseExtensionUrl,
  convertCrxToZip,
  BROWSER_STORES
};