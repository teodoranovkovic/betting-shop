import { spawn } from 'node:child_process';
import zlib from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';

export type SendToRenderer = (channel: string, data: unknown) => void;

export type TicketPrinterOptions = {
    printerName: string;
    dryRun: boolean;
    sendToRenderer?: SendToRenderer;
};

export type PrintResult =
    | { success: true; dryRun: boolean }
    | { success: false; error: string };

export type BuildBytesResult = { bytes: Buffer; summary: string };

function looksLikeXml(value: string): boolean {
    const s = value.replace(/^\uFEFF/, '').trimStart();
    return s.startsWith('<') || s.startsWith('&lt;') || s.startsWith('&#60;');
}

function decodeBasicXmlEntities(value: string): string {
    return value
        .replace(/&#x0*3C;|&#0*60;/gi, '<')
        .replace(/&#x0*3E;|&#0*62;/gi, '>')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

function unwrapCdata(value: string): string {
    const match = value.match(/<!\[CDATA\[([\s\S]*?)\]\]>/i);
    return match ? match[1] : value;
}

function normalizeText(value: string): string {
    return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parsePrintDocumentObject(value: unknown): any | null {
    if (value === undefined || value === null) return null;

    if (typeof value === 'object') {
        return value as any;
    }

    const s = normalizeText(String(value));
    if (s.trim().length === 0) return null;

    const decoded = decodeBasicXmlEntities(unwrapCdata(s));
    if (looksLikeXml(decoded)) {
        try {
            const parser = new XMLParser({
                ignoreAttributes: false,
                attributeNamePrefix: '@_',
                textNodeName: '#text',
                trimValues: true,
                parseTagValue: true,
            });
            return parser.parse(decoded);
        } catch {
            return null;
        }
    }

    try {
        return JSON.parse(s);
    } catch {
        return null;
    }
}

function tryGunzipBase64(b64: string): Buffer | null {
    try {
        const gz = Buffer.from(b64, 'base64');
        if (gz.length < 3 || gz[0] !== 0x1f || gz[1] !== 0x8b) return null;
        return zlib.gunzipSync(gz);
    } catch {
        return null;
    }
}

function tryParseBmpInfo(bmp: Buffer): { width: number; height: number; bpp: number; compression: number } | null {
    try {
        if (bmp.length < 54) return null;
        if (bmp[0] !== 0x42 || bmp[1] !== 0x4d) return null; // 'BM'
        const dibSize = bmp.readUInt32LE(14);
        if (dibSize < 40) return null;
        const width = bmp.readInt32LE(18);
        const height = bmp.readInt32LE(22);
        const bpp = bmp.readUInt16LE(28);
        const compression = bmp.readUInt32LE(30);
        return { width, height: Math.abs(height), bpp, compression };
    } catch {
        return null;
    }
}

function bmpToEscPosRaster(
    bmp: Buffer,
    opts: { maxDots?: number; threshold?: number; chunkHeight?: number } = {}
): Buffer {
    const { maxDots = 576, threshold = 160, chunkHeight = 256 } = opts;

    if (bmp.length < 54) throw new Error('Invalid BMP buffer');
    if (bmp[0] !== 0x42 || bmp[1] !== 0x4d) throw new Error('Unsupported frame: not BMP (missing BM header)');

    const pixelOffset = bmp.readUInt32LE(10);
    const dibSize = bmp.readUInt32LE(14);
    if (dibSize < 40) throw new Error('Unsupported BMP: DIB header too small');

    const srcW = bmp.readInt32LE(18);
    const srcHRaw = bmp.readInt32LE(22);
    const srcH = Math.abs(srcHRaw);
    const bottomUp = srcHRaw > 0;
    const planes = bmp.readUInt16LE(26);
    const bpp = bmp.readUInt16LE(28);
    const compression = bmp.readUInt32LE(30);

    if (planes !== 1) throw new Error(`Unsupported BMP: planes=${planes}`);
    if (compression !== 0) throw new Error(`Unsupported BMP: compression=${compression}`);
    if (bpp !== 24 && bpp !== 32) throw new Error(`Unsupported BMP: bpp=${bpp}`);

    const bytesPerPixel = bpp / 8;
    const rowSize = Math.floor((bpp * srcW + 31) / 32) * 4;
    const pixelDataLen = rowSize * srcH;
    if (pixelOffset + pixelDataLen > bmp.length) throw new Error('Unsupported BMP: truncated pixel data');

    const scale = srcW > maxDots ? maxDots / srcW : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    const widthBytes = Math.ceil(dstW / 8);

    const parts: Buffer[] = [];
    for (let y0 = 0; y0 < dstH; y0 += chunkHeight) {
        const h = Math.min(chunkHeight, dstH - y0);
        const mono = Buffer.alloc(widthBytes * h);

        for (let y = 0; y < h; y += 1) {
            const dstY = y0 + y;
            const srcY = Math.min(srcH - 1, Math.floor(dstY / scale));
            const srcRow = bottomUp ? srcH - 1 - srcY : srcY;
            const rowBase = pixelOffset + srcRow * rowSize;

            for (let x = 0; x < dstW; x += 1) {
                const srcX = Math.min(srcW - 1, Math.floor(x / scale));
                const p = rowBase + srcX * bytesPerPixel;
                const b = bmp[p];
                const g = bmp[p + 1];
                const r = bmp[p + 2];

                const lum = r * 0.299 + g * 0.587 + b * 0.114;
                const isBlack = lum < threshold;
                if (!isBlack) continue;

                const byteIndex = y * widthBytes + (x >> 3);
                const bit = 0x80 >> (x & 7);
                mono[byteIndex] |= bit;
            }
        }

        const xL = widthBytes & 0xff;
        const xH = (widthBytes >> 8) & 0xff;
        const yL = h & 0xff;
        const yH = (h >> 8) & 0xff;

        parts.push(Buffer.from([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]));
        parts.push(mono);
    }

    return Buffer.concat(parts);
}

function toText(value: unknown): string {
    if (value === undefined || value === null) return '';
    return String(value);
}

function clampByte(n: number, fallback: number): number {
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(255, Math.floor(n)));
}

function parseMaybeInt(value: unknown, fallback: number): number {
    const n = Number.parseInt(toText(value), 10);
    return Number.isFinite(n) ? n : fallback;
}

function escPosSetCodePageFromLang(langCode: unknown): Buffer | null {
    // Best-effort mapping. In many Epson-compatible printers:
    // ESC t 2 => CP850 (Multilingual).
    const code = parseMaybeInt(langCode, 0);
    if (code === 850) {
        return Buffer.from([0x1b, 0x74, 0x02]);
    }
    return null;
}

function escPosBarcodeCode128(dataRaw: string, opts?: { printHri?: boolean; align?: 'left' | 'center' | 'right' }): Buffer | null {
    const data = normalizeText(toText(dataRaw)).replace(/\n/g, ' ').trim();
    if (!data) return null;

    // Use subset B by default. Many printers expect the {B prefix.
    const payloadStr = data.startsWith('{') ? data : `{B${data}`;
    const payload = Buffer.from(payloadStr, 'ascii');
    if (payload.length === 0) return null;
    if (payload.length > 255) {
        // ESC/POS length is 1 byte; truncate to keep printer from ignoring the barcode.
        return escPosBarcodeCode128(payloadStr.slice(0, 255), opts);
    }

    const align = opts?.align ?? 'center';
    const alignN = align === 'left' ? 0 : align === 'right' ? 2 : 1;

    // HRI position: 0=none, 2=below (common)
    const hri = opts?.printHri ? 2 : 0;

    // Reasonable defaults (printer-dependent)
    const width = clampByte(3, 3);
    const height = clampByte(96, 96);

    return Buffer.concat([
        Buffer.from([0x1b, 0x61, alignN]), // ESC a n (align)
        Buffer.from([0x1d, 0x48, hri]), // GS H n (HRI position)
        Buffer.from([0x1d, 0x66, 0x00]), // GS f n (HRI font A)
        Buffer.from([0x1d, 0x77, width]), // GS w n (module width)
        Buffer.from([0x1d, 0x68, height]), // GS h n (height)
        Buffer.from([0x1d, 0x6b, 0x49, payload.length]), // GS k m n (CODE128)
        payload,
        Buffer.from([0x0a]),
        Buffer.from([0x1b, 0x61, 0x00]), // back to left
    ]);
}

function escPosBarcodeCode39(dataRaw: string, opts?: { printHri?: boolean; align?: 'left' | 'center' | 'right' }): Buffer | null {
    // CODE39 is very commonly supported on ESC/POS printers.
    // Command uses NUL-terminated form: GS k 4 d1..dk NUL
    const data = normalizeText(toText(dataRaw)).replace(/\n/g, ' ').trim();
    if (!data) return null;

    const align = opts?.align ?? 'center';
    const alignN = align === 'left' ? 0 : align === 'right' ? 2 : 1;
    const hri = opts?.printHri ? 2 : 0;

    // Reasonable defaults
    const width = clampByte(3, 3);
    const height = clampByte(96, 96);

    // CODE39 is usually uppercase; keep as-is but trim.
    const payload = Buffer.from(data, 'ascii');

    return Buffer.concat([
        Buffer.from([0x1b, 0x61, alignN]), // ESC a n
        Buffer.from([0x1d, 0x48, hri]), // GS H n
        Buffer.from([0x1d, 0x66, 0x00]), // GS f n
        Buffer.from([0x1d, 0x77, width]), // GS w n
        Buffer.from([0x1d, 0x68, height]), // GS h n
        Buffer.from([0x1d, 0x6b, 0x04]), // GS k m (CODE39)
        payload,
        Buffer.from([0x00, 0x0a]), // NUL + LF
        Buffer.from([0x1b, 0x61, 0x00]),
    ]);
}

function getBarcodeMode(): 'auto' | 'code128' | 'code39' | 'none' {
    const raw = toText(process.env.RETAIL_BARCODE_MODE).trim().toLowerCase();
    if (raw === 'none') return 'none';
    if (raw === 'code128') return 'code128';
    if (raw === 'code39') return 'code39';
    return 'auto';
}

function getBarcodeRenderMode(): 'auto' | 'escpos' | 'raster' | 'both' {
    const raw = toText(process.env.RETAIL_BARCODE_RENDER).trim().toLowerCase();
    if (raw === 'escpos') return 'escpos';
    if (raw === 'raster') return 'raster';
    if (raw === 'both') return 'both';
    return 'auto';
}

async function renderBarcodePngViaBwipJs(opts: {
    bcid: string;
    text: string;
    includeText: boolean;
    scale?: number;
    height?: number;
}): Promise<{ png: Buffer; width?: number; height?: number } | null> {
    const text = normalizeText(opts.text).replace(/\n/g, ' ').trim();
    if (!text) return null;

    const scale = Number.isFinite(opts.scale) ? Math.max(1, Math.floor(opts.scale!)) : 3;
    const height = Number.isFinite(opts.height) ? Math.max(20, Math.floor(opts.height!)) : 14;

    // In Electron, process.execPath points to the Electron binary, not Node.
    // So we render in-process via bwip-js and keep tryBuildPrintJobBytes() async.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bwipjs = require('bwip-js') as any;

    const bwipOpts = {
        bcid: opts.bcid,
        text,
        includetext: opts.includeText,
        textxalign: 'center',
        scale,
        height,
        paddingwidth: 0,
        paddingheight: 0,
    };

    let png: Buffer;
    try {
        png = await new Promise<Buffer>((resolve, reject) => {
            bwipjs.toBuffer(bwipOpts, (err: any, buffer: Buffer) => {
                if (err) return reject(err);
                resolve(buffer);
            });
        });
    } catch {
        return null;
    }

    if (!png || png.length < 8) return null;

    // PNG decode is done later; optionally attempt to extract IHDR dims cheaply.
    if (png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47) {
        try {
            const w = png.readUInt32BE(16);
            const h = png.readUInt32BE(20);
            return { png, width: w, height: h };
        } catch {
            return { png };
        }
    }

    return { png };
}

function pngToEscPosRaster(
    pngBytes: Buffer,
    opts: { maxDots?: number; threshold?: number; chunkHeight?: number } = {}
): Buffer {
    const { maxDots = 576, threshold = 160, chunkHeight = 256 } = opts;

    // Load PNG synchronously.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PNG } = require('pngjs') as { PNG: any };
    const png = PNG.sync.read(pngBytes);
    const srcW: number = png.width;
    const srcH: number = png.height;
    const data: Buffer = png.data;

    const scale = srcW > maxDots ? maxDots / srcW : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    const widthBytes = Math.ceil(dstW / 8);

    const parts: Buffer[] = [];
    for (let y0 = 0; y0 < dstH; y0 += chunkHeight) {
        const h = Math.min(chunkHeight, dstH - y0);
        const mono = Buffer.alloc(widthBytes * h);

        for (let y = 0; y < h; y += 1) {
            const dstY = y0 + y;
            const srcY = Math.min(srcH - 1, Math.floor(dstY / scale));

            for (let x = 0; x < dstW; x += 1) {
                const srcX = Math.min(srcW - 1, Math.floor(x / scale));
                const p = (srcY * srcW + srcX) * 4;
                const r = data[p];
                const g = data[p + 1];
                const b = data[p + 2];
                const a = data[p + 3];

                // Transparent pixels are treated as white.
                if (a === 0) continue;

                const lum = r * 0.299 + g * 0.587 + b * 0.114;
                const isBlack = lum < threshold;
                if (!isBlack) continue;

                const byteIndex = y * widthBytes + (x >> 3);
                const bit = 0x80 >> (x & 7);
                mono[byteIndex] |= bit;
            }
        }

        const xL = widthBytes & 0xff;
        const xH = (widthBytes >> 8) & 0xff;
        const yL = h & 0xff;
        const yH = (h >> 8) & 0xff;

        parts.push(Buffer.from([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]));
        parts.push(mono);
    }

    return Buffer.concat(parts);
}

function getCutMode(): 'auto' | 'full' | 'partial' | 'none' {
    const raw = toText(process.env.RETAIL_CUT_MODE).trim().toLowerCase();
    if (raw === 'none') return 'none';
    if (raw === 'partial') return 'partial';
    if (raw === 'full') return 'full';
    return 'auto';
}

function dotFeed(parts: Buffer[], dots: number): void {
    let remaining = Math.max(0, Math.floor(dots));
    while (remaining > 0) {
        const n = Math.min(255, remaining);
        parts.push(Buffer.from([0x1b, 0x4a, n])); // ESC J n
        remaining -= n;
    }
}

export async function tryBuildPrintJobBytes(printJobEvent: any): Promise<BuildBytesResult | null> {
    const xmlCandidate =
        printJobEvent?.printDocument ||
        printJobEvent?.content ||
        printJobEvent?.document ||
        printJobEvent?.raw;

    const docObj = parsePrintDocumentObject(xmlCandidate ?? printJobEvent);
    if (!docObj) return null;

    const printDocument = docObj.printDocument ? docObj.printDocument : docObj;
    if (!printDocument) return null;

    const frames = Array.isArray(printDocument.frame)
        ? printDocument.frame
        : printDocument.frame
            ? [printDocument.frame]
            : [];

    if (frames.length === 0) return null;

    const reset = printDocument.reset || {};
    const lang = printDocument.lang || {};
    const barcode = printDocument.barcode || {};

    const summaryLines: string[] = [];
    summaryLines.push('🧾 printDocument summary:');
    summaryLines.push(`- reset: pl=${reset['@_pl'] ?? reset.pl ?? 'n/a'} pw=${reset['@_pw'] ?? reset.pw ?? 'n/a'}`);
    summaryLines.push(`- lang: code=${lang['@_code'] ?? lang.code ?? 'n/a'}`);
    summaryLines.push(
        `- barcode: formatType=${barcode['@_formatType'] ?? barcode.formatType ?? 'n/a'} printOn=${barcode['@_printOn'] ?? barcode.printOn ?? 'n/a'} text=${JSON.stringify(barcode['#text'] ?? barcode.text ?? '')}`
    );
    summaryLines.push(`- frames: ${frames.length}`);

    const parts: Buffer[] = [];
    parts.push(Buffer.from([0x1b, 0x40]));

    // Keep a sane line spacing for text/barcodes. We'll switch to 0 for raster frames later.
    parts.push(Buffer.from([0x1b, 0x33, 0x18])); // ESC 3 24

    const codePage = escPosSetCodePageFromLang(lang['@_code'] ?? lang.code);
    if (codePage) parts.push(codePage);

    // Printer max width in dots (typically 80mm @ 203dpi => 576 dots)
    const MAX_DOTS = 576;

    const barcodeValue = toText(barcode['#text'] ?? barcode.text ?? '');
    const barcodeFormatType = parseMaybeInt(barcode['@_formatType'] ?? barcode.formatType, 0);

    const barcodeMode = getBarcodeMode();
    const barcodeRenderMode = getBarcodeRenderMode();

    // formatType mapping is vendor-specific.
    // Observed input: formatType="5" with payload containing '$', '+', '/', '-' => very compatible with CODE39.
    if (barcodeValue) {
        // Do NOT print human-readable text (numbers) for barcodes.
        const printHri = false;
        let bc: Buffer | null = null;
        let rasterBc: Buffer | null = null;

        if (barcodeMode === 'none') {
            bc = null;
        } else if (barcodeMode === 'code39') {
            bc = escPosBarcodeCode39(barcodeValue, { printHri, align: 'center' });
        } else if (barcodeMode === 'code128') {
            bc = escPosBarcodeCode128(barcodeValue, { printHri, align: 'center' });
        } else {
            // auto: prefer CODE39 for formatType=5; otherwise try CODE128
            bc = barcodeFormatType === 5
                ? escPosBarcodeCode39(barcodeValue, { printHri, align: 'center' })
                : escPosBarcodeCode128(barcodeValue, { printHri, align: 'center' });
        }

        const effectiveRender =
            barcodeRenderMode === 'auto'
                ? barcodeFormatType === 5
                    ? 'raster'
                    : 'escpos'
                : barcodeRenderMode;

        summaryLines.push(
            `- barcode: mode=${barcodeMode} render=${effectiveRender} escpos=${bc ? 'yes' : 'no'} formatType=${barcodeFormatType}`
        );

        if (barcodeMode !== 'none' && (effectiveRender === 'raster' || effectiveRender === 'both')) {
            const bcid =
                barcodeMode === 'code39' || (barcodeMode === 'auto' && barcodeFormatType === 5) ? 'code39' : 'code128';
            const png = await renderBarcodePngViaBwipJs({
                bcid,
                text: barcodeValue,
                includeText: printHri,
                // Scale/height are best-effort; we will downscale to maxDots if needed.
                scale: 3,
                height: 14,
            });

            if (png) {
                try {
                    rasterBc = pngToEscPosRaster(png.png, { maxDots: MAX_DOTS, threshold: 160, chunkHeight: 256 });
                    summaryLines.push(
                        `  - barcode raster: bcid=${bcid} png=${png.width ?? 'n/a'}x${png.height ?? 'n/a'} bytes=${png.png.length}`
                    );
                } catch (e) {
                    const msg = e instanceof Error ? e.message : String(e);
                    summaryLines.push(`  - barcode raster: FAILED (${msg})`);
                    rasterBc = null;
                }
            } else {
                summaryLines.push('  - barcode raster: FAILED (bwip-js render returned null)');
            }
        }

        if (bc && (effectiveRender === 'escpos' || effectiveRender === 'both')) {
            parts.push(bc);

            // Ensure we move down before any raster frames.
            parts.push(Buffer.from([0x1b, 0x4a, 0x40])); // ESC J 64 dots
            parts.push(Buffer.from([0x0a]));
        }

        if (rasterBc) {
            parts.push(rasterBc);
            parts.push(Buffer.from([0x0a]));
            parts.push(Buffer.from([0x1b, 0x4a, 0x60])); // ESC J 96 dots
        }
    }


    // Raster frames: use zero line spacing to avoid gaps between chunks.
    parts.push(Buffer.from([0x1b, 0x33, 0x00]));

    for (let i = 0; i < frames.length; i += 1) {
        const frameStr = frames[i];
        if (typeof frameStr !== 'string' || frameStr.trim().length === 0) continue;

        const bmp = tryGunzipBase64(frameStr.trim());
        if (!bmp) {
            summaryLines.push(`  - frame[${i}]: decode FAILED`);
            continue;
        }

        const bmpInfo = tryParseBmpInfo(bmp);
        if (bmpInfo) {
            summaryLines.push(`  - frame[${i}]: BMP ${bmpInfo.width}x${bmpInfo.height} bpp=${bmpInfo.bpp}`);
        } else {
            summaryLines.push(`  - frame[${i}]: bytes=${bmp.length} (not BMP?) head=${bmp.slice(0, 8).toString('hex')}`);
        }

        const escpos = bmpToEscPosRaster(bmp, { maxDots: MAX_DOTS, threshold: 160, chunkHeight: 256 });
        parts.push(escpos);
        parts.push(Buffer.from([0x0a]));
    }

    const hasCut = !!printDocument.cut;
    const cutMode = getCutMode();
    const cutFeedDots = parseMaybeInt(process.env.RETAIL_CUT_FEED_DOTS, 180);

    // Feed before cutting so the printer doesn't cut into the last raster frame.
    parts.push(Buffer.from([0x1b, 0x33, 0x18])); // ESC 3 24
    parts.push(Buffer.from([0x0a, 0x0a]));
    dotFeed(parts, cutFeedDots);

    summaryLines.push(`- cut: present=${hasCut ? 'yes' : 'no'} mode=${cutMode} feedDots=${cutFeedDots}`);

    if (hasCut && cutMode !== 'none') {
        if (cutMode === 'partial') {
            parts.push(Buffer.from([0x1d, 0x56, 0x01]));
        } else {
            // auto/full defaults to full cut
            parts.push(Buffer.from([0x1d, 0x56, 0x00]));
        }
    }

    return { bytes: Buffer.concat(parts), summary: summaryLines.join('\n') };
}

function printViaLp(printData: Buffer | string, printerName: string): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        const args: string[] = [];
        if (printerName) args.push('-d', printerName);
        args.push('-o', 'raw');

        const child = spawn('lp', args, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (d) => (stdout += d.toString()));
        child.stderr.on('data', (d) => (stderr += d.toString()));
        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
            if (code === 0) return resolve({ stdout, stderr });
            reject(new Error(`lp exited with code ${code}: ${stderr || stdout || 'unknown error'}`));
        });

        if (Buffer.isBuffer(printData)) child.stdin.write(printData);
        else child.stdin.write(String(printData), 'utf8');

        child.stdin.end();
    });
}

export async function handlePrint(
    printData: Buffer | string,
    uniqueEntityId: string | undefined,
    opts: TicketPrinterOptions
): Promise<PrintResult> {
    const { printerName, dryRun, sendToRenderer } = opts;

    sendToRenderer?.('printer-payload', {
        uniqueEntityId,
        payload: Buffer.isBuffer(printData) ? printData.toString('base64') : String(printData),
        payloadType: Buffer.isBuffer(printData) ? 'base64/bytes' : 'text',
    });

    try {
        if (dryRun) {
            sendToRenderer?.('print-result', {
                success: true,
                uniqueEntityId,
                printer: printerName,
                dryRun: true,
            });
            return { success: true, dryRun: true };
        }

        const { stdout } = await printViaLp(printData, printerName);

        sendToRenderer?.('print-result', {
            success: true,
            uniqueEntityId,
            printer: printerName,
        });

        void stdout;
        return { success: true, dryRun: false };
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        sendToRenderer?.('print-result', { success: false, error: msg, uniqueEntityId });
        return { success: false, error: msg };
    }
}
