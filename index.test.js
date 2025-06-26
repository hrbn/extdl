const sinon = require('sinon');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { downloadExt, unpackCrx } = require('./index');

describe('Extension Downloader', () => {
    let fsWriteStub, consoleLogStub, axiosStub;

    beforeEach(() => {
        fsWriteStub = sinon.stub(fs, 'writeFileSync');
        consoleLogStub = sinon.stub(console, 'log');
        axiosStub = sinon.stub(axios, 'get');
        sinon.stub(fs, 'existsSync').returns(true);
        sinon.stub(fs, 'mkdirSync');
    });

    afterEach(() => {
        sinon.restore();
    });

    describe('URL parsing', () => {
        it('should parse Chrome Web Store URLs correctly', async () => {
            axiosStub.resolves({ 
                data: [{ version: '120.0.0.0' }], 
                status: 200
            });
            
            axiosStub.withArgs(sinon.match(/clients2\.google\.com/)).resolves({
                data: Buffer.from('dummy-extension-data'),
                status: 200
            });

            await downloadExt('https://chrome.google.com/webstore/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
            
            expect(axiosStub.calledWith(
                sinon.match(/clients2\.google\.com.*id%3Daaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/)
            )).toBe(true);
        });

        it('should parse Edge Add-on URLs correctly', async () => {
            axiosStub.withArgs(sinon.match(/edge\.microsoft\.com/)).resolves({
                data: Buffer.from('dummy-extension-data'),
                status: 200
            });

            await downloadExt('https://microsoftedge.microsoft.com/addons/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
            
            expect(axiosStub.calledWith(
                sinon.match(/edge\.microsoft\.com.*id%3Daaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/)
            )).toBe(true);
        });

        it('should throw error for invalid URLs', async () => {
            await expect(downloadExt('https://invalid-url.com')).rejects.toThrow('Invalid extension URL');
        });
    });

    describe('File processing', () => {
        it('should unpack CRX files when zip option is true', async () => {
            // Create a mock CRX header
            const mockHeader = new Uint8Array([
                67, 114, 50, 52, // Cr24 magic number
                2, 0, 0, 0,      // version 2
                0, 0, 0, 0,      // key length (0)
                0, 0, 0, 0,      // signature length (0)
                // ZIP data would follow here
            ]);
            
            axiosStub.resolves({ 
                data: [{ version: '120.0.0.0' }], 
                status: 200
            });
            
            axiosStub.withArgs(sinon.match(/clients2\.google\.com/)).resolves({
                data: Buffer.from(mockHeader),
                status: 200
            });

            await downloadExt(
                'https://chrome.google.com/webstore/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                { zip: true }
            );

            expect(fsWriteStub.args[0][1].length).toBeLessThan(mockHeader.length);
        });

        it('should respect custom output directory', async () => {
            axiosStub.resolves({ 
                data: [{ version: '120.0.0.0' }], 
                status: 200
            });
            
            axiosStub.withArgs(sinon.match(/clients2\.google\.com/)).resolves({
                data: Buffer.from('dummy-data'),
                status: 200
            });

            const outDir = './custom/directory';
            await downloadExt(
                'https://chrome.google.com/webstore/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                { outDir }
            );

            expect(fsWriteStub.args[0][0]).toContain('custom/directory');
        });

        it('should apply custom filename when provided', async () => {
            axiosStub.resolves({ 
                data: [{ version: '120.0.0.0' }], 
                status: 200
            });
            
            axiosStub.withArgs(sinon.match(/clients2\.google\.com/)).resolves({
                data: Buffer.from('dummy-data'),
                status: 200
            });

            const customName = 'my-custom-extension';
            await downloadExt(
                'https://chrome.google.com/webstore/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                { name: customName }
            );

            expect(fsWriteStub.args[0][0]).toContain(customName);
        });
    });

    describe('Error handling', () => {
        it('should throw appropriate error when download fails', async () => {
            axiosStub.resolves({ 
                data: [{ version: '120.0.0.0' }], 
                status: 200
            });

            axiosStub.withArgs(sinon.match(/clients2\.google\.com/)).rejects({
                response: { status: 404 }
            });

            await expect(downloadExt('https://chrome.google.com/webstore/detail/example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).rejects.toThrow('HTTP 404');
        });
    });

    describe('CRX unpacking', () => {
        it('should correctly unpack a CRX v2 file', () => {
            // Mock a CRX v2 file header
            const buffer = Buffer.from([
                0x43, 0x72, 0x32, 0x34, // Cr24
                0x02, 0x00, 0x00, 0x00, // Version 2
                0x04, 0x00, 0x00, 0x00, // Key length = 4
                0x04, 0x00, 0x00, 0x00, // Signature length = 4
                0x01, 0x02, 0x03, 0x04, // Key data
                0x05, 0x06, 0x07, 0x08, // Signature data
                0x50, 0x4B, 0x03, 0x04  // ZIP start
            ]);
            
            const result = unpackCrx(buffer);
            
            // Check that result starts with ZIP header
            expect(result[0]).toBe(0x50);
            expect(result[1]).toBe(0x4B);
            expect(result[2]).toBe(0x03);
            expect(result[3]).toBe(0x04);
        });
    });
});