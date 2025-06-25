# ExtDL - Extension Downloader

A command-line tool for downloading browser extensions from multiple browser stores.

## Features

- Supports Chrome Web Store, Microsoft Edge Add-ons, Opera Add-ons, Firefox Add-ons, and Thunderbird Add-ons
- Output in native format (CRX, NEX, XPI) or converted to ZIP

## Supported Browser Stores

| Store | Native Format | Supported URLs |
|-------|---------------|----------------|
| Chrome Web Store | CRX | `chrome.google.com/webstore/*`, `chromewebstore.google.com/*` |
| Microsoft Edge Add-ons | CRX | `microsoftedge.microsoft.com/addons/*` |
| Opera Add-ons | NEX | `addons.opera.com/*` |
| Firefox Add-ons | XPI | `addons.mozilla.org/*` |
| Thunderbird Add-ons | XPI | `addons.thunderbird.net/*` |

## Installation

```bash
git clone https://github.com/hrbn/extdl.git
cd extdl
# For global installation
npm install -g .
# or for local installation
npm install .
```

## Usage

### Command Line Interface

```bash
extdl <extension-url> [options]
```

#### Argument:
- `<extension-url>`: The URL of the extension's listing in the browser store

#### Options

| Option | Alias | Description |
|--------|-------|-------------|
| `--zip` | `-z` | Convert to ZIP format (default: native format) |
| `--output <dir>` | `-o` | Output directory (default: current directory) |
| `--name <name>` | `-n` | Custom filename (without extension) |
| `--help` | `-h` | Show help message |

### Examples

#### Download Chrome extension in native CRX format
```bash
extdl "https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456"
```

#### Download Opera extension as ZIP file
```bash
extdl "https://addons.opera.com/extensions/details/extension-name" --zip
```

#### Download Firefox extension to specific directory
```bash
extdl "https://addons.mozilla.org/firefox/addon/extension-name/" -o downloads
```

#### Download with custom filename
```bash
extdl "https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456" -n "my-extension" --zip
```

#### Download Thunderbird extension
```bash
extdl "https://addons.thunderbird.net/thunderbird/addon/extension-name/" -o downloads
```

## Programmatic Usage

You can also use ExtDL as a Node.js module:

```javascript
const { downloadExtension, parseExtensionUrl, BROWSER_STORES } = require('extdl');

// Download an extension programmatically
async function downloadExample() {
  try {
    const outputPath = await downloadExtension(
      'https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456',
      {
        convertToZip: true,
        outputDirectory: './downloads',
        customFilename: 'my-extension'
      }
    );
    console.log('Downloaded to:', outputPath);
  } catch (error) {
    console.error('Download failed:', error.message);
  }
}

// Parse extension URL to get store info
const extensionInfo = parseExtensionUrl('https://chrome.google.com/webstore/detail/extension-name/abcdefghijklmnopqrstuvwxyz123456');
console.log(extensionInfo); // { id: 'abcdefghijklmnopqrstuvwxyz123456', store: 'chrome' }
```

### API Reference

#### `downloadExtension(extensionUrl, options)`

Downloads an extension from a browser store.

**Parameters:**
- `extensionUrl` (string): URL of the extension in the browser store
- `options` (object, optional):
  - `convertToZip` (boolean): Convert to ZIP format (default: false)
  - `outputDirectory` (string): Output directory (default: '.')
  - `customFilename` (string): Custom filename without extension (default: extension ID)

**Returns:** Promise that resolves to the output file path

#### `parseExtensionUrl(extensionUrl)`

Parses an extension URL and extracts store information.

**Parameters:**
- `extensionUrl` (string): URL of the extension

**Returns:** Object with `id`, `store`, and optional `domain` properties, or null if invalid

#### `convertCrxToZip(crxBuffer)`

Converts a CRX file buffer to ZIP format by removing CRX headers.

**Parameters:**
- `crxBuffer` (Buffer): CRX file buffer

**Returns:** ZIP file buffer

## File Formats

### Native Formats

- **CRX (Chrome/Edge)**: Chrome's proprietary extension format with digital signatures
- **NEX (Opera)**: Opera's extension format
- **XPI (Firefox/Thunderbird)**: Mozilla's extension format (essentially a ZIP file)

### ZIP Conversion

When using the `--zip` flag, extensions are converted to standard ZIP archives:
- CRX files have their headers stripped to reveal the underlying ZIP structure
- NEX files are converted to ZIP format
- XPI files are already ZIP-compatible

## System Requirements

- Node.js 12.0 or higher
- Internet connection for downloading extensions
- Chrome/Chromium browser (for accurate version detection when downloading Chrome/Edge extensions)

## Platform Support

- **macOS**: Full support with automatic Chrome version detection
- **Windows**: Full support with registry-based Chrome version detection
- **Linux**: Full support with command-line Chrome version detection

## Troubleshooting

### Common Issues

1. **"Invalid extension URL" error**
   - Ensure you're using a supported browser store URL
   - Check that the URL format matches the expected patterns

2. **Download fails**
   - Verify internet connection
   - Some extensions may have regional restrictions
   - Try again later if the store is temporarily unavailable

3. **Chrome version detection fails**
   - The tool will fall back to a default Chrome version
   - Manually install Chrome if not present on the system

### Error Messages

- **HTTP errors**: Network issues or invalid extension URLs
- **File system errors**: Insufficient permissions or disk space
- **Parsing errors**: Malformed extension store URLs

## Contributing

Contributions are welcome! Please feel free to submit pull requests or report issues.

### Development

1. Clone the repository
2. Install dependencies: `npm install`
3. Make your changes
4. Test with various extension URLs
5. Submit a pull request

## License

ISC License - see LICENSE file for details

## Author

hrbn <hrbn@users.noreply.github.com>

## Changelog

### v1.0.0
- Initial release
- Support for Chrome, Edge, Opera, Firefox, and Thunderbird stores
- Native format and ZIP conversion support
- Cross-platform compatibility
- Command-line and programmatic interfaces
