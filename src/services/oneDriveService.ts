export const getGraphToken = async (): Promise<string> => {
  const tokenResponse = await fetch('/api/graph/token');
  if (!tokenResponse.ok) {
    const errText = await tokenResponse.text();
    throw new Error(`Failed to get Graph token: ${errText}`);
  }
  const data = await tokenResponse.json();
  if (!data.access_token) {
    console.error("Token response:", data);
    throw new Error('Failed to generate Graph API token from proxy.');
  }
  return data.access_token;
};

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const FOLDER = 'SirteFlow_Reports';

export const uploadEmployeePDF = async (
  file: File,
  uid: string,
  userName: string,
  userEmail: string,
  userSection: string,
  db: any,
  onProgress?: (pct: number) => void
): Promise<void> => {
  const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
  const fileName = `${Date.now()}_${file.name}`;
  
  const uploadResult = await uploadPDFToOneDrive(file, 'pending', fileName, onProgress);

  const docId = Math.random().toString(36).substring(2, 15);
  await setDoc(
    doc(db, 'unstructured_requests', docId),
    {
      id:                 docId,
      senderId:           uid,
      senderName:         userName,
      userEmail:          userEmail,
      userSection:        userSection,
      fileName:           fileName,
      fileUrl:            uploadResult.url,
      itemId:             uploadResult.itemId,
      status:             'معلق',
      isGlobal:           false,
      targetRole:         'مدير',
      targetSection:      userSection,
      signaturesMetadata: [],
      createdAt:          serverTimestamp(),
      sentAt:             serverTimestamp(),
      repliedAt:          null,
    }
  );
};

export const uploadPDFToOneDrive = async (
  file: File,               // Pass the File directly
  subfolder: 'pending' | 'signed',
  fileName: string,
  onProgress?: (pct: number) => void
): Promise<{ url: string, itemId: string }> => {
  console.log('[Frontend] 1. uploadPDFToOneDrive called for:', fileName);

  // Use FormData — binary, no Base64, no JSON
  const formData = new FormData();
  formData.append('file', file, fileName);
  formData.append('subfolder', subfolder);
  formData.append('fileName', fileName);

  console.log('[Frontend] 2. FormData prepared. Sending POST request to /api/graph/upload-onedrive...');

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable && onProgress) {
        const pct = Math.round((e.loaded / e.total) * 100);
        onProgress(pct);
      }
    });

    xhr.addEventListener('load', () => {
      console.log('[Frontend] 3. XHR returned with HTTP status:', xhr.status);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const result = JSON.parse(xhr.responseText);
          console.log('[Frontend] 5. Upload success payload:', result);
          resolve({ url: result.webUrl || result.downloadUrl, itemId: result.itemId });
        } catch (e) {
          console.error('[Frontend] Failed to parse JSON response:', xhr.responseText);
          reject(new Error('Invalid JSON response from server'));
        }
      } else {
        console.error('[Frontend] 4. Server returned an error:', xhr.responseText);
        reject(new Error(xhr.responseText || `Server returned ${xhr.status}`));
      }
    });

    xhr.addEventListener('error', () => 
      reject(new Error('Network error'))
    );

    xhr.open('POST', '/api/graph/upload-onedrive');
    xhr.send(formData);
  });
};
