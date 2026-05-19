import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import * as dotenv from 'dotenv';
import cors from 'cors';
import multer from 'multer';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.js';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const canvasReq = require('canvas');
const { createCanvas, Canvas, Image } = canvasReq;

// Fix for Node.js Canvas in pdfjs-dist
(global as any).Canvas = Canvas;
(global as any).Image = Image;
(global as any).createCanvas = createCanvas;

// Custom canvas factory for Node.js
class NodeCanvasFactory {
  create(width: number, height: number) {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(canvasAndContext: any, width: number, height: number) {
    canvasAndContext.canvas.width = width;
    canvasAndContext.canvas.height = height;
  }
  destroy(canvasAndContext: any) {
    canvasAndContext.canvas.width = 0;
    canvasAndContext.canvas.height = 0;
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 } // 20MB
});

async function getAccessToken() {
  const tenantId = (process.env.AZURE_TENANT_ID || process.env.MS_GRAPH_TENANT_ID || process.env.VITE_AZURE_TENANT_ID || process.env.VITE_MICROSOFT_TENANT_ID || '').replace(/['"]/g, '').trim();
  const clientId = (process.env.AZURE_CLIENT_ID || process.env.MS_GRAPH_CLIENT_ID || process.env.VITE_AZURE_CLIENT_ID || process.env.VITE_MICROSOFT_CLIENT_ID || '').replace(/['"]/g, '').trim();
  const clientSecret = (process.env.AZURE_CLIENT_SECRET || process.env.MS_GRAPH_CLIENT_SECRET || process.env.VITE_AZURE_CLIENT_SECRET || process.env.VITE_MICROSOFT_CLIENT_SECRET || '').replace(/['"]/g, '').trim();

  if (!tenantId || !clientId || !clientSecret) {
    throw new Error('Missing Azure/Microsoft Secrets in Cloud Configuration');
  }

  const response = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: clientId,
      scope: 'https://graph.microsoft.com/.default',
      client_secret: clientSecret,
      grant_type: 'client_credentials'
    })
  });

  if (!response.ok) {
    const errorData = await response.text();
    throw new Error(`Failed to get access token: ${errorData}`);
  }

  const tokenData = await response.json();
  return tokenData.access_token;
}

async function convertToPdfHelper(accessToken: string, fileBase64: string, extension: string, targetEmail: string) {
  const driveFileName = `temp_${Date.now()}.${extension || 'docx'}`;
  const driveBaseUrl = 'https://graph.microsoft.com/v1.0/sites/root/drive';
  
  // 1. Upload to OneDrive
  const uploadRes = await fetch(`${driveBaseUrl}/root:/${driveFileName}:/content`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/octet-stream'
    },
    body: Buffer.from(fileBase64, 'base64')
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`OneDrive upload failed: ${errText}`);
  }
  
  const uploadData = await uploadRes.json();
  const fileId = uploadData.id;

  // 2. Download as PDF
  const pdfRes = await fetch(`${driveBaseUrl}/items/${fileId}/content?format=pdf`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${accessToken}`
    }
  });

  if (!pdfRes.ok) {
    const errText = await pdfRes.text();
    throw new Error(`PDF Conversion download failed: ${errText}`);
  }

  const arrayBuffer = await pdfRes.arrayBuffer();
  const pdfBase64 = Buffer.from(arrayBuffer).toString('base64');

  // 3. Delete temporary file
  await fetch(`${driveBaseUrl}/items/${fileId}`, {
    method: 'DELETE',
    headers: {
      'Authorization': `Bearer ${accessToken}`
    }
  });

  return pdfBase64;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  app.get('/api/ping', (req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/graph/proxy-pdf', async (req, res) => {
    try {
      const url = req.query.url as string;
      if (!url) return res.status(400).json({ error: 'Missing url param' });

      console.log('[Proxy-PDF] Request for URL:', url);
      const token = await getAccessToken();
      const b64 = Buffer.from(url).toString('base64');
      const encodedUrl = 'u!' + b64.replace(/\//g, '_').replace(/\+/g, '-').replace(/=+$/, '');
      
      const graphUrl = `https://graph.microsoft.com/v1.0/shares/${encodedUrl}/driveItem/content`;
      
      const response = await fetch(graphUrl, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (!response.ok) {
        const err = await response.text();
        throw new Error(`Graph API error: ${err}`);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Access-Control-Allow-Origin', '*');
      
      if (req.query.download) {
        res.setHeader('Content-Disposition', 'attachment; filename="signed-document.pdf"');
      }

      const buffer = await response.arrayBuffer();
      res.send(Buffer.from(buffer));
    } catch (error: any) {
      console.error('[Proxy-PDF] Error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/graph/token", async (req, res) => {
    try {
      const accessToken = await getAccessToken();
      res.json({ access_token: accessToken });
    } catch (error: any) {
      console.error("Token Error:", error);
      res.status(500).json({ error: error.message || 'Internal error' });
    }
  });

  // API Routes
  app.post("/api/graph/create-draft", async (req, res) => {
    try {
      const data = req.body;
      
      const accessToken = await getAccessToken();

      const { toEmail, subject, attachmentBase64, fileName, contentType, convertToPdf } = data;

      if (!toEmail || !attachmentBase64) {
        return res.status(400).json({ error: 'Missing required fields: toEmail, attachmentBase64' });
      }

      let finalAttachmentBase64 = attachmentBase64;
      let finalFileName = fileName || "Attachment";
      let finalContentType = contentType || "application/octet-stream";

      if (convertToPdf) {
        const extMatch = finalFileName.match(/\.([^.]+)$/);
        const originalExtension = extMatch ? extMatch[1] : 'docx'; // default guess
        
        finalAttachmentBase64 = await convertToPdfHelper(accessToken, attachmentBase64, originalExtension, toEmail);
        finalFileName = finalFileName.replace(/\.[^/.]+$/, "") + ".pdf";
        finalContentType = "application/pdf";
      }

      const payload = {
        subject: subject || "New Document Draft",
        body: {
          contentType: "HTML",
          content: "Please find the attached document."
        },
        toRecipients: [
          {
            emailAddress: {
              address: toEmail
            }
          }
        ],
        attachments: [
          {
            "@odata.type": "#microsoft.graph.fileAttachment",
            name: finalFileName,
            contentType: finalContentType,
            contentBytes: finalAttachmentBase64
          }
        ]
      };

      const response = await fetch(`https://graph.microsoft.com/v1.0/users/${toEmail}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errorStr = await response.text();
        console.error('[Graph API Error Details]:', errorStr); // LOG THIS TO BACKEND TERMINAL!
        // Send the exact Microsoft error to the frontend so we can debug it
        return res.status(response.status).json({ error: errorStr }); 
      }

      const draftResult = await response.json();
      res.json({ success: true, message: "Draft created successfully", result: draftResult });
    } catch (error: any) {
      console.error("createDraft Error:", error);
      res.status(500).json({ error: error.message || 'Internal error creating draft' });
    }
  });

  app.post("/api/graph/convert-pdf", async (req, res) => {
    try {
      const data = req.body;
      
      const accessToken = await getAccessToken();

      const { fileBase64, extension, targetEmail } = data;

      if (!fileBase64 || !targetEmail) {
        return res.status(400).json({ error: 'Missing required fields: fileBase64, targetEmail' });
      }

      const pdfBase64 = await convertToPdfHelper(accessToken, fileBase64, extension, targetEmail);

      res.json({ 
        success: true, 
        message: "PDF converted successfully",
        pdfBase64: pdfBase64 
      });
    } catch (error: any) {
      console.error("convertPdf Error:", error);
      res.status(500).json({ error: error.message || 'Internal error converting PDF' });
    }
  });

  app.post(
    '/api/graph/upload-onedrive',
    upload.single('file'),      // multer reads binary
    async (req, res) => {
      try {
        console.log('[Upload] Route hit');
        
        if (!req.file) {
          return res.status(400).json(
            { error: 'No file received' }
          );
        }
  
        const fileName  = req.body.fileName  || req.file.originalname;
        const subfolder = req.body.subfolder || 'pending';
        const filePath  = `SirteFlow_Reports/${subfolder}/${fileName}`;
  
        console.log('[Upload] File size:', 
          req.file.size, 'bytes');
        console.log('[Upload] Target path:', filePath);
  
        // Get Graph API token (App-Only)
        const token = await getAccessToken();
        console.log('[Upload] Token acquired');
  
        // Upload binary directly to SharePoint
        const graphUrl = 
          `https://graph.microsoft.com/v1.0` +
          `/sites/root/drive/root:/${filePath}:/content`;
  
        const uploadRes = await fetch(graphUrl, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/pdf',
            'Content-Length': String(req.file.size),
          },
          body: req.file.buffer,  // raw binary — no Base64
        });
  
        if (!uploadRes.ok) {
          const errText = await uploadRes.text();
          console.error('[Upload] Graph error:', errText);
          return res.status(500).json(
            { error: errText }
          );
        }
  
        const uploadData = await uploadRes.json();
        const itemId     = uploadData.id;
        console.log('[Upload] File uploaded, id:', itemId);
  
        // Create shareable link
        const linkRes = await fetch(
          `https://graph.microsoft.com/v1.0` +
          `/drives/${uploadData.parentReference.driveId}` +
          `/items/${itemId}/createLink`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              type: 'view',
              scope: 'organization',
            }),
          }
        );
  
        const linkData    = await linkRes.json();
        const webUrl      = linkData.link?.webUrl;
        const rawUrl      = uploadData['@microsoft.graph.downloadUrl'] || webUrl;
  
        if (!webUrl) {
          return res.status(500).json(
            { error: 'Could not create share link' }
          );
        }
  
        console.log('[Upload] Done:', webUrl);
        return res.status(200).json({ downloadUrl: rawUrl, webUrl, itemId });
  
      } catch (err: any) {
        console.error('[Upload] Catch error:', err);
        return res.status(500).json(
          { error: err.message }
        );
      }
    }
  );

  app.get('/api/render-page', async (req, res) => {
    try {
      const itemId  = req.query.itemId  as string;
      const pageNum = parseInt(req.query.page as string || '1');
      const scale   = parseFloat(req.query.scale as string || '2.0');

      if (!itemId) {
        return res.status(400).json({ error: 'itemId required' });
      }

      console.log(`[Render] Page ${pageNum} of item ${itemId}`);
      // @ts-ignore
      const getDocFn = typeof pdfjsLib.getDocument === 'function' ? pdfjsLib.getDocument : pdfjsLib.default?.getDocument;

      if (typeof getDocFn !== 'function') {
        throw new Error(`pdfjsLib.getDocument could not be found.`);
      }

      // 1. Download PDF from SharePoint
      const token    = await getAccessToken();
      const fileRes  = await fetch(
        `https://graph.microsoft.com/v1.0/sites/root/drive/items/${itemId}/content`,
        { headers: { 'Authorization': `Bearer ${token}` }}
      );

      if (!fileRes.ok) {
        return res.status(404).json({ error: 'File not found on SharePoint' });
      }

      const arrayBuffer = await fileRes.arrayBuffer();
      const uint8Array  = new Uint8Array(arrayBuffer);

      // 2. Load PDF with pdfjs-dist (Node.js mode)
      const pdfjsPath = './node_modules/pdfjs-dist';
      const loadingTask = getDocFn({
        data:                uint8Array,
        cMapUrl:             pdfjsPath + '/cmaps/',
        cMapPacked:          true,
        standardFontDataUrl: pdfjsPath + '/standard_fonts/',
        fontExtraProperties: true,
        disableFontFace:     true, // Force path rendering on server
        disableCreateImageBitmap: true,
        isEvalSupported:     false,
      });

      const pdf        = await loadingTask.promise;
      const totalPages = pdf.numPages;

      if (pageNum < 1 || pageNum > totalPages) {
        return res.status(400).json({
          error: `Page ${pageNum} out of range. Total: ${totalPages}`
        });
      }

      // 3. Render the requested page
      const page       = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: Number(scale) || 2.0 });

      // 1. Instantiate the factory
      const canvasFactory = new NodeCanvasFactory();
      const canvasAndContext = canvasFactory.create(viewport.width, viewport.height);

      // White background
      canvasAndContext.context.fillStyle = '#ffffff';
      canvasAndContext.context.fillRect(0, 0, viewport.width, viewport.height);

      // 2. Build the render context and INJECT the factory
      const renderContext = {
        canvasContext: canvasAndContext.context as any,
        viewport: viewport,
        canvasFactory: canvasFactory as any
      };

      // 3. Render the page
      await page.render(renderContext).promise;

      // 4. Send image buffer to frontend
      const buffer = canvasAndContext.canvas.toBuffer('image/png');
      
      res.setHeader('X-Total-Pages', totalPages.toString());
      res.setHeader('Content-Type', 'image/png');
      res.send(buffer);

    } catch (error: any) {
      console.error('[Server Render Error]:', error);
      res.status(500).json({ error: error.message });
    }
  });


  // Express Global Error Handler (to prevent HTML error pages)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('[Express Error]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || 'Internal Server Error' });
    }
  });

  // API 404 handler
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.url}` });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api).*/, (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
