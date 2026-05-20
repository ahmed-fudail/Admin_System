import React, { useState, useEffect, useRef } from 'react';
import { db, app } from '../lib/firebase';
import { collection, query, where, onSnapshot, doc, updateDoc, serverTimestamp, setDoc, deleteDoc } from 'firebase/firestore';
import { useAuthStore } from '../store/authStore';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { UploadCloud, FileText, CheckCircle, Clock, Search, Link as LinkIcon, RotateCcw, Mail, X, ZoomIn, ZoomOut, Save } from 'lucide-react';
import { uploadEmployeePDF, uploadPDFToOneDrive, getGraphToken } from '../services/oneDriveService';

import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

import PlacedSignature from './PlacedSignature';
import { ConfirmDialog } from './ConfirmDialog';
import { playSound } from '../lib/soundUtils';

const getProxyUrl = (url: string) => {
  return `/api/graph/proxy-pdf?url=${encodeURIComponent(url)}`;
};

interface ESignTabProps {
  // Add props if any
}

interface SignaturesMetadata {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  signatureType: 1 | 2;
}

interface UnstructuredRequest {
  id: string;
  senderId: string;
  senderName: string;
  fileUrl: string;
  fileName?: string;
  itemId?: string;
  userEmail?: string;
  userSection?: string;
  status: 'معلق' | 'مكتمل' | 'مسودة';
  isGlobal?: boolean;
  targetRole: string;
  targetSection: string;
  signaturesMetadata?: SignaturesMetadata[];
  createdAt?: any;
  signedAt?: any;
  sentAt?: any;
  repliedAt?: any;
  signedFileUrl?: string;
}

export default function ESignTab(_props: ESignTabProps) {
  const { user } = useAuthStore();
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [requests, setRequests] = useState<UnstructuredRequest[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<UnstructuredRequest | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [toast, setToast] = useState<{msg: string; type: 'success' | 'error'} | null>(null);
  const [requestToDelete, setRequestToDelete] = useState<string | null>(null);

  const handleDownload = (url: string, fileName: string) => {
    try {
      // Attempt cache busting safely
      const cacheBustedUrl = url + (url.includes('?') ? '&' : '?') + `cb=${new Date().getTime()}`;
      
      // Create a hidden iframe to trigger the download without navigating away
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.src = cacheBustedUrl;
      document.body.appendChild(iframe);
      
      // Clean up iframe after a few seconds
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 5000);

    } catch (error) {
      console.error("Download failed, falling back to new tab:", error);
      window.open(url, '_blank');
    }
  };

  const showToast = (msg: string, type: 'success'|'error' = 'success') => {
    if (type === 'success') { playSound.success(); } else { playSound.error(); }
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const [sig1Preview, setSig1Preview] = useState<string>('');
  const [sig2Preview, setSig2Preview] = useState<string>('');

  useEffect(() => { 
    const s1 = localStorage.getItem('esign_sig1'); 
    const s2 = localStorage.getItem('esign_sig2'); 
    if (s1) setSig1Preview(s1); 
    if (s2) setSig2Preview(s2); 
  }, []);

  const handleSig1Upload = (e: React.ChangeEvent<HTMLInputElement>) => { 
    const file = e.target.files?.[0]; 
    if (!file) return; 
    const reader = new FileReader(); 
    reader.onload = (ev) => { 
      const base64 = ev.target?.result as string; 
      localStorage.setItem('esign_sig1', base64); 
      setSig1Preview(base64); 
    }; 
    reader.readAsDataURL(file); 
  };

  const handleSig2Upload = (e: React.ChangeEvent<HTMLInputElement>) => { 
    const file = e.target.files?.[0]; 
    if (!file) return; 
    const reader = new FileReader(); 
    reader.onload = (ev) => { 
      const base64 = ev.target?.result as string; 
      localStorage.setItem('esign_sig2', base64); 
      setSig2Preview(base64); 
    }; 
    reader.readAsDataURL(file); 
  };

  const userRoleFullStr = user?.role || '';
  const isGlobal = userRoleFullStr.includes('Super Admin') || user?.empId === '8842' || user?.email === 'blurship@gmail.com' || userRoleFullStr.includes('مدير إدارة') || userRoleFullStr.includes('مدير');

  const isManager = userRoleFullStr.includes('مدير') || user?.section?.includes('التصنيع');
  const isTargetManager = userRoleFullStr.includes('مدير') || userRoleFullStr.includes('مراقب');

  const fetchRequests = () => {
    let q = query(collection(db, 'unstructured_requests'));

    if (!isGlobal && isTargetManager) {
      q = query(
        collection(db, 'unstructured_requests'),
        where('targetRole', '==', 'مدير'),
        where('targetSection', '==', user?.section || 'عام')
      );
    } else if (!isTargetManager) {
      q = query(
        collection(db, 'unstructured_requests'),
        where('userEmail', '==', user?.email)
      );
    }

    const unsub = onSnapshot(q, (snapshot) => {
      const data: UnstructuredRequest[] = [];
      snapshot.forEach((doc) => {
        data.push({ id: doc.id, ...doc.data() } as UnstructuredRequest);
      });
      setRequests(data);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'unstructured_requests');
    });

    return unsub;
  };

  useEffect(() => {
    const unsub = fetchRequests();
    return () => unsub();
  }, [user?.email, user?.section, JSON.stringify(user?.role)]);

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRequestToDelete(id);
  };

  const confirmDelete = async () => {
    if (!requestToDelete) return;
    try {
      await deleteDoc(doc(db, 'unstructured_requests', requestToDelete));
      showToast('تم حذف الطلب بنجاح', 'success');
    } catch (err: any) {
      showToast('خطأ في الحذف: ' + err.message, 'error');
    } finally {
      setRequestToDelete(null);
    }
  };

  const displayedRequests = requests.filter(req => {
    // If viewing as an Employee (My Requests):
    if (!isTargetManager) {
      return req.userEmail === user?.email;
    }
    
    // If viewing as a Manager (Pending Requests):
    const isPending = req.status === 'معلق';
    const hasSectionAccess = isGlobal || req.userSection === user?.section;
    
    return isPending && hasSectionAccess;
  }).sort((a, b) => {
    const timeA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
    const timeB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
    return timeB - timeA;
  });

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    console.log('[Frontend] A. Upload button/input triggered!');
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadProgress(0);
    try {
      // 1. Upload to OneDrive & Save Metadata to Firestore (Handled entirely by the isolated service)
      await uploadEmployeePDF(
          file, 
          user?.uid || '', 
          user?.empName || user?.email || '', 
          user?.email || '',
          user?.section || 'عام',
          db,
          (pct) => setUploadProgress(pct)
      );
      showToast('تم رفع المستند بنجاح عبر مسار Microsoft الآمن.', 'success');
    } catch (error) {
      console.error('Upload failed:', error);
      showToast('حدث خطأ أثناء الرفع. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      // Reset file input if necessary
      if (e.target) e.target.value = '';
    }
  };

  if (selectedRequest) {
    return (
      <PDFSignerView 
        request={selectedRequest} 
        onClose={() => setSelectedRequest(null)} 
      />
    );
  }

  return (
    <div className="p-6 bg-slate-900 rounded-2xl border border-slate-800 text-right" dir="rtl">
      <h2 className="text-2xl font-bold text-white mb-6">التوقيع الإلكتروني E-Sign</h2>

      {user?.role === 'مدير' && (
        <div> 
          <h3>إعدادات التوقيع</h3> 
          <label>التوقيع الأول</label> 
          <input type="file" accept="image/*" onChange={handleSig1Upload} /> 
          {sig1Preview && <img src={sig1Preview} style={{height:60}} />} 
          <label>التوقيع الثاني</label> 
          <input type="file" accept="image/*" onChange={handleSig2Upload} /> 
          {sig2Preview && <img src={sig2Preview} style={{height:60}} />} 
        </div>
      )}

      {!isTargetManager && (
        <div className="mb-8 p-6 bg-slate-800 rounded-xl border border-slate-700">
          <h3 className="text-lg font-bold text-slate-200 mb-4">رفع مستند جديد للتوقيع</h3>
          <div className="flex items-center gap-4">
            <input 
              type="file" 
              accept=".pdf" 
              onChange={handleUpload}
              disabled={isUploading}
              className="text-white file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-sky-50 file:text-sky-700 hover:file:bg-sky-100 disabled:opacity-50"
            />
            {isUploading && <span className="text-sky-400">جاري الرفع...</span>}
          </div>
          {uploadProgress > 0 && uploadProgress < 100 && (
            <div style={{ width: '100%', height: 8, background: '#e0e0e0', borderRadius: 4, marginTop: 12 }}>
              <div style={{
                width: `${uploadProgress}%`,
                height: '100%',
                background: '#0078d4',
                borderRadius: 4,
                transition: 'width 0.3s ease',
              }} />
            </div>
          )}
          {toast && (
            <div style={{
              position: 'fixed',
              bottom: 24,
              right: 24,
              padding: '12px 20px',
              background: toast.type === 'success' ? '#107c10' : '#d32f2f',
              color: 'white',
              borderRadius: 6,
              zIndex: 9999,
              fontFamily: 'inherit',
              direction: 'rtl',
            }}>
              {toast.msg}
            </div>
          )}
          {statusMessage && <p className="mt-4 text-emerald-400">{statusMessage}</p>}
        </div>
      )}

      <div>
        <h3 className="text-lg font-bold text-slate-200 mb-4">
          {isTargetManager ? 'الطلبات المعلقة' : 'طلباتي'}
        </h3>
        {displayedRequests.length === 0 ? (
          <p className="text-slate-400">لا توجد طلبات حالياً.</p>
        ) : (
          <div className="space-y-4">
            {displayedRequests.map(req => (
              <div key={req.id} className="bg-slate-800 p-4 rounded-xl border border-slate-700 flex justify-between items-center hover:bg-slate-750 transition-colors">
                <div className="flex items-center gap-4">
                  <FileText className="text-sky-400 w-8 h-8" />
                  <div>
                    <p className="text-white font-bold">{req.senderName}</p>
                    <p className="text-sm text-slate-400">الحالة: {req.status}</p>
                    <div className="text-xs text-slate-500 flex flex-col sm:flex-row flex-wrap gap-2 mt-1">
                      {req.createdAt && (
                        <span dir="ltr">
                          تاريخ الطلب: {req.createdAt?.toDate ? req.createdAt.toDate().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : new Date(req.createdAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      {req.sentAt && (
                        <span dir="ltr">
                          أُرسل: {req.sentAt?.toDate ? req.sentAt.toDate().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : new Date(req.sentAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      {req.repliedAt && (
                        <span dir="ltr">
                          رُدّ: {req.repliedAt?.toDate ? req.repliedAt.toDate().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : new Date(req.repliedAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 items-center">
                  {isTargetManager && req.status === 'معلق' ? (
                    <>
                      <button 
                        onClick={() => setSelectedRequest(req)}
                        className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold transition-colors"
                      >
                        معاينة وتوقيع
                      </button>
                      <button 
                        onClick={(e) => handleDelete(req.id, e)} 
                        className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-bold transition-colors"
                      >
                        حذف
                      </button>
                    </>
                  ) : req.status === 'مكتمل' && req.signedFileUrl ? (
                    <>
                      <button 
                       onClick={() => handleDownload(`/api/graph/proxy-pdf?url=${encodeURIComponent(req.signedFileUrl!)}&download=1`, `signed_${req.id}.pdf`)}
                       className="bg-sky-500 hover:bg-sky-600 text-white px-4 py-2 rounded-lg font-bold inline-block transition-colors"
                      >
                       تحميل المستند المعتمد
                     </button>
                     {!isTargetManager && (
                       <button 
                         onClick={(e) => handleDelete(req.id, e)} 
                         className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-bold transition-colors"
                       >
                         حذف
                       </button>
                     )}
                    </>
                  ) : (!isTargetManager) ? (
                    <button 
                      onClick={(e) => handleDelete(req.id, e)} 
                      className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-bold transition-colors"
                    >
                      حذف
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {requestToDelete && (
        <ConfirmDialog
          message="هل أنت متأكد من إلغاء وحذف هذا الطلب؟"
          onConfirm={confirmDelete}
          onCancel={() => setRequestToDelete(null)}
          danger={true}
        />
      )}
    </div>
  );
}

// Subcomponents: PDFSignerView, PDFViewer, DroppablePageOverlay, SignaturePalette

function PDFSignerView({ request, onClose }: { request: UnstructuredRequest, onClose: () => void }) {
  const [numPages, setNumPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pageImageUrl, setPageImageUrl] = useState<string | null>(null);
  const [isImageLoading, setIsImageLoading] = useState(false);
  
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [uploadProgress, setUploadProgress] = useState(0);
  const [toast, setToast] = useState<{msg: string; type: 'success' | 'error'} | null>(null);
  const activeTouchSigRef = useRef<{ sigType: number; sigSrc: string } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dropZoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!wrapperRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (let entry of entries) {
        setDimensions({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    ro.observe(wrapperRef.current);
    return () => ro.disconnect();
  }, []);

  const showToast = (msg: string, type: 'success'|'error' = 'success') => {
    if (type === 'success') { playSound.success(); } else { playSound.error(); }
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadPageImage = async (itemId: string, page: number) => {
    setIsImageLoading(true);
    setPageImageUrl(null);
    setPdfError(null);
    
    try {
      // 1. Fetch the raw PDF blob from our simplified backend
      const response = await fetch(`/api/render-page?itemId=${itemId}`);
      if (!response.ok) throw new Error("Failed to fetch PDF");
      const arrayBuffer = await response.arrayBuffer();

      // 2. Load the PDF in the browser
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      setNumPages(pdf.numPages);
      
      // 3. Get the requested page
      const pdfPage = await pdf.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 2.0 }); // Adjust scale for quality
      
      // 4. Render to an in-memory HTML5 Canvas
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error("Failed to get canvas context");
      
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      
      await pdfPage.render({ canvasContext: context, viewport: viewport }).promise;
      
      // 5. Convert to Base64 Image URL and set it to your state
      const imageUrl = canvas.toDataURL('image/png');
      setPageImageUrl(imageUrl);
      setIsImageLoading(false);
    } catch (error) {
      console.error("Frontend PDF Render Error:", error);
      setIsImageLoading(false);
      setPdfError("Failed to load page image from server.");
    }
  };

  useEffect(() => {
    if (request?.itemId) {
      loadPageImage(request.itemId, currentPage);
    } else {
      setPdfError("لم يتم العثور على المعرف الخاص بالملف (itemId) في SharePoint.");
    }
  }, [request?.itemId, currentPage]);
  
  const [signatures, setSignatures] = useState<(SignaturesMetadata & { id: string, pixelX?: number, pixelY?: number })[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showPostActionModal, setShowPostActionModal] = useState(false);
  const [finalSignedUrl, setFinalSignedUrl] = useState<string | null>(null);
  const [finalSignedBytes, setFinalSignedBytes] = useState<Uint8Array | null>(null);

  // Cached transparent PNG versions
  const [cachedSignaturesDataUrl, setCachedSignaturesDataUrl] = useState<Record<number, string>>({});

  const sig1 = localStorage.getItem('esign_sig1') || 'https://placehold.co/400x200/white/blue?text=Sig_1';
  const sig2 = localStorage.getItem('esign_sig2') || 'https://placehold.co/400x200/white/red?text=Sig_2';

  const signatureImages = [
    { type: 1, url: sig1 },
    { type: 2, url: sig2 }
  ];

  const removeWhiteBackground = (imgElement: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = imgElement.naturalWidth || 400;
    canvas.height = imgElement.naturalHeight || 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(imgElement, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Make near-white pixels transparent
      if (r > 220 && g > 220 && b > 220) {
        data[i + 3] = 0; // alpha = 0
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/png');
  };

  useEffect(() => {
    // Process signature images once to get PNGs with no white bg
    const cache: Record<number, string> = {};
    Promise.all(signatureImages.map(sig => {
      return new Promise<void>((resolve) => {
        const img = new Image();
        if (!sig.url.startsWith('data:')) {
          img.crossOrigin = 'Anonymous';
        }
        img.onload = () => {
          cache[sig.type] = removeWhiteBackground(img);
          resolve();
        };
        img.onerror = () => {
           // Fallback if CORS fails on placeholders
           const canvas = document.createElement('canvas');
           canvas.width = 400; canvas.height = 200;
           const ctx = canvas.getContext('2d');
           if (ctx) {
             ctx.fillStyle = sig.type === 1 ? 'blue' : 'red';
             ctx.font = '30px Arial';
             ctx.fillText('Signature ' + sig.type, 50, 100);
           }
           cache[sig.type] = canvas.toDataURL('image/png');
           resolve();
        };
        img.src = sig.url;
      });
    })).then(() => setCachedSignaturesDataUrl(cache));
  }, []);



  const removeWhiteBackgroundFromURL = (
    src: string
  ): Promise<string> => new Promise(resolve => {
    const img    = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload   = () => {
      const c   = document.createElement('canvas');
      c.width   = img.naturalWidth;
      c.height  = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d   = ctx.getImageData(
        0, 0, c.width, c.height
      );
      for (let i = 0; i < d.data.length; i += 4) {
        if (d.data[i]   > 220 && 
            d.data[i+1] > 220 && 
            d.data[i+2] > 220) {
          d.data[i+3] = 0;
        }
      }
      ctx.putImageData(d, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.src = src;
  });

  const flattenSignatures = async () => {
    try {
      setIsProcessing(true);
      // Fetch original PDF
      const pdfBytes = await fetch(getProxyUrl(request.fileUrl)).then(res => res.arrayBuffer());
      const { PDFDocument, BlendMode } = await import('pdf-lib');
      const pdfLibDoc = await PDFDocument.load(pdfBytes);

      for (const sig of signatures) {
        const pageIndex = sig.page - 1;
        if (pageIndex < 0 || pageIndex >= pdfLibDoc.getPageCount()) continue;

        const page = pdfLibDoc.getPage(pageIndex);
        const rotationAngle = page.getRotation().angle;
        const { width, height } = page.getSize(); // Logical dimensions

        // 1. Determine Visual Dimensions (what the user actually sees on screen)
        const isLandscape = rotationAngle === 90 || rotationAngle === 270;
        const visualWidth = isLandscape ? height : width;
        const visualHeight = isLandscape ? width : height;

        // 2. Calculate Visual Signature Dimensions & Position (in PDF points)
        // sig.x and sig.y are percentages (0.0 to 1.0) relative to visual width/height
        const sigVisualWidth = sig.width * visualWidth;
        const sigVisualHeight = sig.height * visualHeight;
        const sigVisualX = sig.x * visualWidth;
        const sigVisualY = sig.y * visualHeight; // Distance from visual TOP

        // 3. Map Visual Coordinates back to Logical PDF Coordinates (Bottom-Left Origin)
        let drawX = 0, drawY = 0;

        if (rotationAngle === 0 || rotationAngle === 360) {
          drawX = sigVisualX;
          drawY = visualHeight - sigVisualY - sigVisualHeight;
        } else if (rotationAngle === 90) {
          drawX = sigVisualY;
          drawY = visualWidth - sigVisualX - sigVisualWidth;
        } else if (rotationAngle === 180) {
          drawX = visualWidth - sigVisualX - sigVisualWidth;
          drawY = sigVisualY;
        } else if (rotationAngle === 270) {
          drawX = visualHeight - sigVisualY - sigVisualHeight;
          drawY = sigVisualX;
        }

        const pngDataUrl = cachedSignaturesDataUrl[sig.signatureType] || signatureImages.find(i => i.type === sig.signatureType)?.url;
        if (pngDataUrl) {
          const cleanPng = await removeWhiteBackgroundFromURL(pngDataUrl);
          const b64 = cleanPng.split(',')[1];
          const bin = atob(b64);
          const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));

          const pngImage = await pdfLibDoc.embedPng(bytes);
          page.drawImage(pngImage, {
            x: drawX,
            y: drawY,
            width: isLandscape ? sigVisualHeight : sigVisualWidth,
            height: isLandscape ? sigVisualWidth : sigVisualHeight,
            blendMode: BlendMode.Multiply
          });
        }
      }

      const signedBytes = await pdfLibDoc.save();
      setFinalSignedBytes(signedBytes);

      const signedFileName = `signed_${request.id}.pdf`;
      const signedFile = new File(
        [new Blob([signedBytes.buffer], 
          {type: 'application/pdf'})],
        signedFileName,
        {type: 'application/pdf'}
      );
      const uploadResult = await uploadPDFToOneDrive(signedFile, 'signed', signedFileName, (pct) => setUploadProgress(pct));

      setFinalSignedUrl(uploadResult.url);

      // Update Firestore
      const requestDoc = doc(db, 'unstructured_requests', request.id);
      
      const cleanSignaturesMetadata = signatures.map(s => {
        const copy: any = { ...s };
        delete copy.id;
        return copy;
      });

      await updateDoc(requestDoc, {
        status: 'مكتمل',
        signedFileUrl: uploadResult.url,
        itemId: uploadResult.itemId,
        repliedAt: serverTimestamp(),
        // keep signedAt logic
        signedAt: serverTimestamp(),
        signaturesMetadata: cleanSignaturesMetadata
      });

      showToast('تم اعتماد وإرجاع المستند بنجاح', 'success');
      setShowPostActionModal(true);
      setIsProcessing(false);
      setUploadProgress(0);
    } catch (err: any) {
      console.error('Flatten error:', err);
      showToast('فشل التوقيع: ' + err.message, 'error');
      setIsProcessing(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950 z-50 flex" dir="rtl">
      
      {/* Sidebar Palette */}
      <div className="w-64 bg-slate-900 border-l border-slate-800 p-4 flex flex-col items-center">
        <div className="flex items-center justify-between w-full mb-6 text-white pb-4 border-b border-white/10">
          <h3 className="font-bold">التوقيعات</h3>
          <button onClick={onClose} className="p-2 hover:bg-slate-800 rounded-full text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <p className="text-xs text-slate-400 text-center mb-6">اسحب التوقيع وأفلته على المستند</p>

        {signatureImages.map(sig => {
          const sigSrc = cachedSignaturesDataUrl[sig.type] || sig.url;
          return (
          <div 
            key={sig.type}
            className="w-full mb-4 bg-white/5 border border-white/10 p-2 rounded-xl cursor-grab hover:bg-white/10 transition-colors"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', sig.type.toString());
              e.dataTransfer.setData('sigType', sig.type.toString());
              e.dataTransfer.setData('sigSrc', sigSrc);
            }}
          >
            <img 
              src={sigSrc} 
              alt={`Signature ${sig.type}`} 
              className="w-full h-auto object-contain filter drop-shadow-md brightness-110" 
              style={{ touchAction: 'none', cursor: 'grab' }}
              onTouchStart={(e) => {
                activeTouchSigRef.current = { sigType: sig.type, sigSrc: sigSrc }; 
                e.currentTarget.style.opacity = '0.5';
              }}
              onTouchEnd={(e) => { 
                e.currentTarget.style.opacity = '1'; 

                if (!activeTouchSigRef.current || !dropZoneRef.current) return;

                const touch = e.changedTouches[0];
                const rect = dropZoneRef.current.getBoundingClientRect();

                if (
                  touch.clientX >= rect.left &&
                  touch.clientX <= rect.right &&
                  touch.clientY >= rect.top &&
                  touch.clientY <= rect.bottom
                ) {
                  const x = (touch.clientX - rect.left) / rect.width;
                  const y = (touch.clientY - rect.top) / rect.height;

                  const touchSigType = activeTouchSigRef.current.sigType as 1 | 2;

                  setSignatures(prev => [...prev, {
                    id: Math.random().toString(),
                    page: currentPage,
                    x, y,
                    width: 0.22, 
                    height: 0.09,
                    signatureType: touchSigType
                  }]);
                }
                activeTouchSigRef.current = null;
              }}
            />
          </div>
        )})}
        
        <div className="mt-auto w-full pt-4 border-t border-white/10">
          {uploadProgress > 0 && uploadProgress < 100 && (
            <div style={{ width: '100%', height: 8, background: '#e0e0e0', borderRadius: 4, marginBottom: 12 }}>
              <div style={{
                width: `${uploadProgress}%`,
                height: '100%',
                background: '#10b981',
                borderRadius: 4,
                transition: 'width 0.3s ease',
              }} />
            </div>
          )}
          <button 
            onClick={flattenSignatures}
            disabled={isProcessing}
            className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {isProcessing ? <Clock className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            اعتماد وحفظ
          </button>
        </div>
      </div>

      {/* Main PDF Viewer */}
      <div className="flex-1 overflow-auto bg-slate-800 relative flex flex-col items-center py-8">
        
        {/* Toolbar */}
        <div className="bg-slate-900 rounded-full border border-slate-700 px-6 py-2 mb-6 flex items-center gap-4 text-white shadow-xl sticky top-4 z-10">
          <button disabled={currentPage <= 1} onClick={() => setCurrentPage(p => p - 1)} className="hover:text-sky-400 disabled:opacity-30">السابق</button>
          <span className="text-sm font-mono tracking-widest">{currentPage} / {numPages}</span>
          <button disabled={currentPage >= numPages} onClick={() => setCurrentPage(p => p + 1)} className="hover:text-sky-400 disabled:opacity-30">التالي</button>
        </div>

        {/* PDF Page Container */}
        {pdfError ? (
          <div className="bg-white p-6 rounded shadow-xl flex flex-col items-center justify-center gap-4 text-center max-w-md">
            <div className="w-12 h-12 bg-red-100 text-red-500 rounded-full flex items-center justify-center">
              <X className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-slate-800">تعذر عرض المستند هنا</h4>
            <p className="text-slate-500 text-sm">{pdfError}</p>
            <p className="text-xs text-slate-400">ملفات SharePoint تمنع أحياناً العرض المباشر. يمكنك فتح الملف مباشرةً:</p>
            <a href={request.fileUrl} target="_blank" rel="noopener noreferrer" className="mt-2 bg-sky-500 text-white px-4 py-2 rounded font-bold hover:bg-sky-600">
              فتح المستند في تبويب جديد
            </a>
          </div>
        ) : (
          <div 
            ref={wrapperRef}
            className="shadow-2xl bg-white block relative mx-auto"
            style={{ width: '100%', maxWidth: '900px', margin: '0 auto', display: 'block' }}
          >
            {isImageLoading && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.8)', zIndex: 20 }}>
                <span style={{ fontSize: '18px', fontWeight: 'bold' }}>جاري تحميل المستند عالي الدقة...</span>
              </div>
            )}
            
            {/* High-quality server-rendered page */}
            {pageImageUrl && (
              <img
                src={pageImageUrl}
                alt={`صفحة ${currentPage}`}
                style={{ display: 'block', width: '100%', height: 'auto', userSelect: 'none', WebkitUserDrag: 'none' }}
                draggable={false}
              />
            )}

            {pageImageUrl && (
              <div
                ref={dropZoneRef}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  margin: 0,
                  padding: 0,
                  boxSizing: 'border-box',
                  zIndex: 10,
                  background: 'transparent',
                }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={(e) => {
                e.preventDefault();
                const sigTypeStr = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('sigType');
                if (!sigTypeStr) return;
                const sigType = Number(sigTypeStr);
                const rect = e.currentTarget.getBoundingClientRect();
                const offsetX = e.clientX - rect.left;
                const offsetY = e.clientY - rect.top;
                
                const defaultWidth = 150;
                const defaultHeight = 75;

                setSignatures(prev => [...prev, {
                  id: Math.random().toString(),
                  page: currentPage,
                  x: offsetX / rect.width,
                  y: offsetY / rect.height,
                  width: defaultWidth / rect.width,
                  height: defaultHeight / rect.height,
                  signatureType: sigType as 1 | 2
                }]);
              }}
            >
              {signatures.filter(s => s.page === currentPage).map(sig => (
                 <PlacedSignature 
                   key={sig.id}
                   placement={{
                     id: sig.id,
                     page: sig.page,
                     x: sig.x,
                     y: sig.y,
                     width: sig.width,
                     height: sig.height,
                     signatureType: sig.signatureType,
                     sigSrc: cachedSignaturesDataUrl[sig.signatureType] || signatureImages.find(i => i.type === sig.signatureType)?.url || ''
                   }}
                   containerWidth={dimensions.width}
                   containerHeight={dimensions.height}
                   onMove={(id, x, y) => setSignatures(prev => prev.map(s => s.id === id ? { ...s, x, y } : s))}
                   onResize={(id, width, height) => setSignatures(prev => prev.map(s => s.id === id ? { ...s, width, height } : s))}
                   onRemove={(id) => setSignatures(prev => prev.filter(s => s.id !== id))}
                 />
              ))}
            </div>
            )}
          </div>
        )}
      </div>

      {showPostActionModal && (
        <PostActionModal 
          request={request}
          signedBytes={finalSignedBytes}
          onClose={() => {
            setShowPostActionModal(false);
            onClose();
          }}
        />
      )}
      
      {toast && (
        <div style={{
          position: 'fixed',
          bottom: 24,
          right: 24,
          padding: '12px 20px',
          background: toast.type === 'success' ? '#107c10' : '#d32f2f',
          color: 'white',
          borderRadius: 6,
          zIndex: 9999,
          fontFamily: 'inherit',
          direction: 'rtl',
        }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}


function PostActionModal({ request, signedBytes, onClose }: any) {
  const { user } = useAuthStore();
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);

  const handleReturn = async () => {
    setLoading(true);
    try {
      const docRef = doc(db, 'unstructured_requests', request.id);
      await updateDoc(docRef, { status: 'مكتمل' });
      setToast('تم إرجاع المستند للموظف بنجاح.');
      setTimeout(onClose, 2000);
    } catch (e) {
      setToast('حدث خطأ.');
    }
  };

  const handleOutlook = async () => {
    setLoading(true);
    try {
      if (!signedBytes) throw new Error("لا توجد بيانات المستند");
      if (!user?.email) throw new Error("البريد الإلكتروني غير متوفر");
      
      const toBase64 = (buffer: Uint8Array) => {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        const chunk = 8192;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        return window.btoa(binary);
      };
      const base64String = toBase64(signedBytes);
      
      const targetEmail = user.officialEmail || user.employeeData?.EmpEmail || user.email;

      const payload = {
        toEmail: targetEmail,
        subject: "مستند موقع: " + request.senderName,
        fileName: `signed_${request.id}.pdf`,
        attachmentBase64: base64String,
        contentType: "application/pdf"
      };

      const response = await fetch('/api/graph/create-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      if (!response.ok) {
        let errData;
        try {
          errData = await response.json();
        } catch {
          errData = await response.text();
        }
        console.error("Draft API Failed. Microsoft says:", errData);
        setToast("فشل إنشاء المسودة: راجع الـ Console");
        setLoading(false);
        return;
      }
      
      const docRef = doc(db, 'unstructured_requests', request.id);
      await updateDoc(docRef, { status: 'مسودة' });

      setToast('تم حفظ المسودة في Outlook بنجاح ✓');
      setTimeout(onClose, 2000);

    } catch (e: any) {
      setToast('حدث خطأ أثناء الاتصال بالبريد.');
      console.error(e);
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm" dir="rtl">
      <div className="bg-[#0f172a] rounded-2xl border border-white/10 w-full max-w-md shadow-2xl p-6 text-center">
        <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-500/50">
          <CheckCircle className="w-8 h-8 text-emerald-500" />
        </div>
        <h3 className="text-xl font-bold text-white mb-2">تم توقيع المستند بنجاح</h3>
        <p className="text-sm text-slate-400 mb-8">اختر الإجراء التالي للمستند الموقع.</p>

        <div className="flex gap-4">
          <button 
             disabled={loading}
             onClick={handleReturn}
             className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl border border-slate-700 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            <RotateCcw className="w-5 h-5" /> إرجاع للموظف
          </button>
          <button 
             disabled={loading}
             onClick={handleOutlook}
             className="flex-1 bg-sky-600 hover:bg-sky-500 text-white font-bold py-3 rounded-xl border border-sky-500 flex items-center justify-center gap-2 transition-all disabled:opacity-50 shadow-lg shadow-sky-600/20"
          >
            <Mail className="w-5 h-5" /> مسودة Outlook
          </button>
        </div>

        {toast && <div className="mt-6 text-sm font-bold text-emerald-400 bg-emerald-500/10 py-2 rounded-lg">{toast}</div>}
      </div>
    </div>
  );
}
