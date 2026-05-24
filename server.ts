import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import * as dotenv from 'dotenv';
import cors from 'cors';
import multer from 'multer';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.js';
import admin from 'firebase-admin';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

try {
  if (admin.apps.length === 0) {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
      console.error("CRITICAL: FIREBASE_SERVICE_ACCOUNT env variable is missing! Falling back to default credentials.");
      admin.initializeApp({
        projectId: process.env.VITE_FIREBASE_PROJECT_ID
      });
      console.log('Firebase Admin Initialized using default credentials.');
    } else {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id || process.env.VITE_FIREBASE_PROJECT_ID // <--- CRITICAL FIX: Explicitly inject the project ID
      });
      console.log("Firebase Admin Initialized Successfully with Project ID:", serviceAccount.project_id || process.env.VITE_FIREBASE_PROJECT_ID);
    }
  }
} catch (error) {
  console.error("Firebase Admin Initialization Error:", error);
}

function getBackendDb() {
  const dbId = process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID;
  const app = admin.apps[0];
  
  // Safely clean up and process custom database names
  const cleanedDbId = dbId ? String(dbId).trim() : '';
  const isInvalidId = !cleanedDbId || 
                      cleanedDbId === "" || 
                      cleanedDbId === "(default)" || 
                      cleanedDbId === "undefined" || 
                      cleanedDbId === "null" ||
                      cleanedDbId.toLowerCase() === "none";

  if (!isInvalidId) {
    console.log(`[Backend DB] Initializing Firestore instance with Custom Database ID: "${cleanedDbId}"`);
    return getFirestore(app, cleanedDbId);
  }
  
  console.log(`[Backend DB] Initializing Firestore instance with default database`);
  return getFirestore(app);
}

async function safeDbGet(collectionName: string, docId: string) {
  try {
    return await getBackendDb().collection(collectionName).doc(docId).get();
  } catch (e: any) {
    if (e.message?.includes('NOT_FOUND') || e.message?.includes('5 NOT_FOUND') || e.code === 5) {
      console.warn(`[safeDbGet] Custom DB not found or unavailable, falling back to default DB for ${collectionName}/${docId}`);
      return await admin.firestore().collection(collectionName).doc(docId).get();
    }
    throw e;
  }
}

async function safeDbSet(collectionName: string, docId: string, data: any, options?: { merge: boolean }) {
  try {
    if (options) {
      return await getBackendDb().collection(collectionName).doc(docId).set(data, options);
    }
    return await getBackendDb().collection(collectionName).doc(docId).set(data);
  } catch (e: any) {
    if (e.message?.includes('NOT_FOUND') || e.message?.includes('5 NOT_FOUND') || e.code === 5) {
      console.warn(`[safeDbSet] Custom DB not found or unavailable, falling back to default DB for ${collectionName}/${docId}`);
      if (options) {
        return await admin.firestore().collection(collectionName).doc(docId).set(data, options);
      }
      return await admin.firestore().collection(collectionName).doc(docId).set(data);
    }
    throw e;
  }
}

async function safeDbAdd(collectionName: string, data: any) {
  try {
    return await getBackendDb().collection(collectionName).add(data);
  } catch (e: any) {
    if (e.message?.includes('NOT_FOUND') || e.message?.includes('5 NOT_FOUND') || e.code === 5) {
      console.warn(`[safeDbAdd] Custom DB not found or unavailable, falling back to default DB for ${collectionName}`);
      return await admin.firestore().collection(collectionName).add(data);
    }
    throw e;
  }
}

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
  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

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

  // FCM Notification Engine Functions and Endpoints
  async function sendSystemNotification(targetEmpId: string, title: string, body: string, actionUrl?: string) {
    try {
      console.log(`[FCM Engine] Querying token for targetEmpId: ${targetEmpId}`);
      const userDoc = await safeDbGet('system_roles', String(targetEmpId));
      let token = '';
      if (userDoc.exists) {
        token = userDoc.data()?.fcmToken || '';
      }
      
      if (!token) {
        const empDoc = await safeDbGet('employees', String(targetEmpId));
        if (empDoc.exists) {
          token = empDoc.data()?.fcmToken || '';
        }
      }

      if (!token) {
        console.log(`[FCM Engine] No FCM token found for user: ${targetEmpId}. Cannot send push notification.`);
        return { success: false, message: 'No registered FCM token for user' };
      }

      console.log(`[FCM Engine] Dispatching push notification to token for ${targetEmpId}`);
      const message = {
        token: token,
        notification: {
          title: title,
          body: body,
        },
        data: {
          actionUrl: actionUrl || '/',
          click_action: 'FLUTTER_NOTIFICATION_CLICK'
        },
      };

      const response = await admin.messaging().send(message);
      console.log('[FCM Engine] Push notification sent successfully:', response);
      return { success: true, response };
    } catch (error: any) {
      console.error('[FCM Engine] Error sending push notification:', error);
      let errorMsg = error.message || 'Error occurred during push notification dispatch';
      if (errorMsg.includes('NOT_FOUND') || errorMsg.includes('5 NOT_FOUND') || error.code === 5 || error.code === 'messaging/registration-token-not-registered') {
        errorMsg = 'FCM token might be unregistered/expired, or Firebase Cloud Messaging API (v1) is not enabled under APIs & Services in Google Cloud Console. Please ensure the API is fully enabled.';
      }
      return { success: false, error: errorMsg };
    }
  }

  app.post('/api/notifications/register-token', async (req, res) => {
    try {
      const { empId, token } = req.body;
      if (!empId || !token) {
        return res.status(400).json({ error: 'Missing empId or token' });
      }

      console.log(`[FCM Endpoint] Registering FCM token for empId: ${empId}`);
      
      await safeDbSet('system_roles', String(empId), {
        fcmToken: token,
        fcmTokenUpdatedAt: new Date().toISOString()
      }, { merge: true });

      try {
        await safeDbSet('employees', String(empId), {
          fcmToken: token,
          fcmTokenUpdatedAt: new Date().toISOString()
        }, { merge: true });
      } catch (e) {
        console.warn(`[FCM Endpoint] Warning updating employees collection for ${empId}:`, e);
      }

      try {
        await admin.messaging().subscribeToTopic([token], 'all_employees');
        console.log(`[FCM Endpoint] Subscribed token to 'all_employees' topic`);
      } catch (subErr: any) {
        console.error(`[FCM Endpoint] Failed to subscribe token to topic:`, subErr);
      }

      return res.json({ success: true, message: 'FCM token registered and subscribed to all_employees' });
    } catch (error: any) {
      console.error('[FCM Endpoint] Register token error:', error);
      return res.status(500).json({ error: error.message || 'Internal error registering token' });
    }
  });

  app.post('/api/notifications/send', async (req, res) => {
    try {
      const { targetEmpId, title, body, actionUrl } = req.body;
      if (!targetEmpId || !title || !body) {
        return res.status(400).json({ error: 'Missing targetEmpId, title, or body' });
      }

      const result = await sendSystemNotification(targetEmpId, title, body, actionUrl);
      return res.json(result);
    } catch (error: any) {
      console.error('[FCM Endpoint] Send notification error:', error);
      return res.status(500).json({ error: error.message || 'Internal error sending notification' });
    }
  });

  app.post('/api/notifications/broadcast', async (req, res) => {
    try {
      const { title, body, actionUrl, senderEmpId, role } = req.body;
      console.log(`[FCM Endpoint] Broadcast requested. senderEmpId: ${senderEmpId}, role from request: ${role}`);
      
      if (!title || !body) {
        return res.status(400).json({ error: 'Missing title or body' });
      }

      // Pre-validation to shield broadcasting to authenticated systems
      if (senderEmpId || role) {
        let isAuthorized = false;

        // 1. First, check direct role from request body if available
        if (role && typeof role === 'string') {
          const userRole = role.toLowerCase();
          const allowedRoles = ['admin', 'manager', 'super admin', 'مدير', 'مدير النظام', 'مسؤول'];
          
          if (allowedRoles.includes(userRole) || allowedRoles.some(r => userRole.includes(r))) {
            console.log(`[FCM Endpoint] Authorized directly via role from request body: "${role}"`);
            isAuthorized = true;
          }
        }

        // 2. If not already matches, fall back to checking Database roles for senderEmpId
        if (!isAuthorized && senderEmpId) {
          try {
            const adminDoc = await safeDbGet('system_roles', String(senderEmpId));
            if (adminDoc.exists) {
              const roleData = adminDoc.data();
              const isSysAdmin = roleData?.isSysAdmin || roleData?.isGlobalAdmin || false;
              const dbRole = roleData?.role ? String(roleData.role).toLowerCase() : '';
              const allowedDbRoles = ['admin', 'manager', 'super admin', 'مدير', 'مدير النظام', 'مسؤول'];
              
              const isDbManager = dbRole === 'مدير' || 
                                  dbRole.includes('مدير') || 
                                  allowedDbRoles.includes(dbRole) || 
                                  allowedDbRoles.some(r => dbRole.includes(r));

              if (isSysAdmin || isDbManager) {
                console.log(`[FCM Endpoint] Authorized via Database Role. isSysAdmin: ${isSysAdmin}, role: "${dbRole}"`);
                isAuthorized = true;
              }
            } else {
              console.warn(`[FCM Endpoint] Sender metadata not found in system_roles for empId: ${senderEmpId}`);
            }
          } catch (dbErr) {
            console.error('[FCM Endpoint] Database validation error during authorization check:', dbErr);
          }
        }

        // 3. Fallback check for system admins or developers (e.g. blurship@gmail.com, or specific empId)
        if (!isAuthorized && senderEmpId === '8842') {
          console.log(`[FCM Endpoint] Authorized via specific developer fallback empId: ${senderEmpId}`);
          isAuthorized = true;
        }

        if (!isAuthorized) {
          console.warn(`[FCM Endpoint] Unauthorized broadcast attempt. senderEmpId: ${senderEmpId}, role: ${role}`);
          return res.status(403).json({ error: 'Unauthorized: Only administrators or managers can broadcast messages.' });
        }
      }

      // Backup announcement to Firestore system_announcements so it acts as an in-app fallback
      try {
        await safeDbAdd('system_announcements', {
          title: title,
          message: body,
          targetAudience: 'الجميع',
          createdBy: senderEmpId || 'مدير النظام',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() // Expires in 30 days
        });
        console.log('[FCM Endpoint] Backed up announcement to Firestore successfully');
      } catch (dbErr) {
        console.error('[FCM Endpoint] Failed to backup announcement to Firestore:', dbErr);
      }

      console.log(`[FCM Endpoint] Broadcasting message to topic "all_employees"`);
      const message = {
        topic: 'all_employees',
        notification: {
          title: title,
          body: body,
        },
        data: {
          actionUrl: actionUrl || '/',
          click_action: 'FLUTTER_NOTIFICATION_CLICK'
        },
      };

      try {
        const response = await admin.messaging().send(message);
        console.log('[FCM Endpoint] Broadcast sent to all_employees topic:', response);
        return res.json({ success: true, response });
      } catch (fcmErr: any) {
        console.warn('[FCM Endpoint] FCM Direct delivery failed, but template was successfully saved to Firestore:', fcmErr);
        let errorMsg = fcmErr.message || 'FCM dispatch error';
        if (errorMsg.includes('NOT_FOUND') || errorMsg.includes('5 NOT_FOUND') || fcmErr.code === 5) {
          errorMsg = 'ميزة إشعارات الهواتف المحمولة لم تفعل في Google Cloud (أو لا يوجد أجهزة نشطة). تم حفظ التعميم ونشره فوراً داخل التطبيق كخيار بديل.';
        }
        return res.json({ 
          success: true, 
          savedInMemory: true,
          response: 'FIRESTORE_FALLBACK_OK',
          warning: errorMsg,
          message: 'تم حفظ التعميم ونشره فوراً داخل خطة الإعلانات بالتطبيق كبديل لتعذر الإرسال الخارجي.'
        });
      }
    } catch (error: any) {
      console.error('[FCM Endpoint] General Broadcast route failure:', error);
      return res.status(500).json({ error: error.message || 'خطأ عام في خادم بث الإعلانات' });
    }
  });

  // API Routes
  
  app.post('/api/admin/reset-password', async (req, res) => {
    try {
      const auth = getAuth();
      const { empId, adminEmail } = req.body;
      if (!empId || !adminEmail) {
        return res.status(400).json({ error: 'Missing empId or adminEmail' });
      }
      
      const password = 'sirte@1234';
      const email = `${empId}@sirte.com`;

      try {
        const user = await auth.getUserByEmail(email);
        await auth.updateUser(user.uid, { password });
        console.log(`Password reset for existing user: ${email} by ${adminEmail}`);
        return res.json({ success: true, message: 'Password reset successfully', action: 'updated' });
      } catch (error: any) {
        if (error.code === 'auth/user-not-found') {
          await auth.createUser({
            email,
            password,
            emailVerified: true
          });
          console.log(`Created new user: ${email} by ${adminEmail}`);
          return res.json({ success: true, message: 'User created with default password', action: 'created' });
        } else {
          throw error;
        }
      }
    } catch (error: any) {
      console.error("Admin Reset Password Error:", error);
      return res.status(500).json({ error: error.message || 'Internal server error reset password' });
    }
  });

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

      console.log(`[Render] Download PDF of item ${itemId}`);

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
      const fileBuffer = Buffer.from(arrayBuffer);
      
      res.setHeader('Content-Type', 'application/pdf');
      res.send(fileBuffer);

    } catch (error: any) {
      console.error('[Server Render Error]:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch PDF from SharePoint' });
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

  // Update your server listen execution
  app.listen(port, '0.0.0.0', () => {
    console.log(`Firebase Admin Initialized Successfully`);
    console.log(`Server running dynamically on port: ${port}`);
  });
}

startServer();
