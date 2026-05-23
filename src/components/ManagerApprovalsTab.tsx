import React, { useState, useEffect } from 'react';
import { collection, query, where, getDocs, doc, updateDoc, getDoc, serverTimestamp, deleteDoc, or, and, arrayUnion, addDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuthStore } from '../store/authStore';
import { sendPushNotification } from '../lib/notificationService';
import { CheckCircle, XCircle, FileText, Clock, Download, Send, Trash2, UserCheck, History, User } from 'lucide-react';
import PizZip from 'pizzip';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { handleFirestoreError, OperationType } from '../lib/firestore-errors';
import { getInboxQuery } from '../lib/inboxHelpers';

function AuditTrailTimeline({ auditTrail }: { auditTrail?: any[] }) {
  if (!auditTrail || auditTrail.length === 0) {
    return (
      <div className="bg-black/10 p-3 rounded-lg border border-white/5 text-center mt-4">
        <p className="text-[9px] text-slate-500 italic">لا يوجد سجل تاريخي متاح لهذا الطلب</p>
      </div>
    );
  }

  return (
    <div className="mt-6 pt-4 border-t border-white/5">
      <h4 className="text-[10px] font-bold text-amber-500 uppercase tracking-widest flex items-center gap-2 mb-4 pr-1">
        <History className="w-3 h-3" /> سجل المراجعة والتسلسل الزمني
      </h4>
      <div className="relative border-r border-white/10 pr-4 space-y-4 mr-2">
        {auditTrail.map((entry: any, idx: number) => (
          <div key={idx} className="relative">
            {/* Timeline Dot */}
            <div className="absolute -right-[21px] top-1.5 w-2 h-2 rounded-full bg-amber-500/80 border border-[#1e293b]" />
            
            <div className="bg-black/20 rounded-lg p-2.5 border border-white/5">
              <div className="flex justify-between items-start mb-1">
                <span className="text-[9px] font-bold text-white bg-white/5 px-1.5 py-0.5 rounded">
                  {entry.action}
                </span>
                <span className="text-[8px] text-slate-500 font-mono">
                  {entry.timestamp ? new Date(entry.timestamp).toLocaleString('ar-SA') : '---'}
                </span>
              </div>
              
              <div className="flex items-center gap-1.5 mb-1">
                <User className="w-2.5 h-2.5 text-amber-500/50" />
                <span className="text-[9px] font-medium text-slate-400">
                  {entry.userName} 
                  <span className="text-slate-600 mr-1">({entry.role})</span>
                </span>
              </div>
              
              {entry.details && (
                <p className="text-[9px] text-slate-500 italic pr-4 mt-1 border-r border-amber-500/20">
                  {entry.details}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ManagerApprovalsTab({ isGlobalAdmin }: { isGlobalAdmin?: boolean }) {
  const { user } = useAuthStore();
  const [requests, setRequests] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewReq, setPreviewReq] = useState<any | null>(null);
  const [forwardInput, setForwardInput] = useState<{ [key: string]: string }>({});
  const [actionComments, setActionComments] = useState<{ [key: string]: string }>({});

  useEffect(() => {
    fetchRequests();
    fetchTemplates();
  }, [user?.empId, user?.section, user?.email, JSON.stringify(user?.role), isGlobalAdmin]);

  const fetchTemplates = async () => {
    try {
      const snap = await getDocs(collection(db, "document_templates"));
      setTemplates(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    } catch (err) {
      console.warn("Failed to fetch templates setting", err);
    }
  };

  const fetchRequests = async () => {
    setLoading(true);
    try {
      if (!user?.empId && !isGlobalAdmin) return;
      
      const q = getInboxQuery(db, user, isGlobalAdmin || false);
      if (!q) {
        setLoading(false);
        return;
      }
      
      const snap = await getDocs(q);
      let fetchedData = snap.docs.map(doc => {
        const d = doc.data() as any;
        return { id: doc.id, ...d };
      });
      
      // Removed client-side filtering since the backend query enforces bounds
      
      const data = fetchedData.sort((a: any, b: any) => {
        const timeA = a.createdAt?.toDate?.()?.getTime() || 0;
        const timeB = b.createdAt?.toDate?.()?.getTime() || 0;
        return timeB - timeA;
      });
      setRequests(data);
    } catch (err: any) {
      console.error(err);
      handleFirestoreError(err, OperationType.LIST, 'form_requests');
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (id: string, status: string) => {
    try {
      let userName = user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || user?.empId || "Unknown");
      const today = new Date().toISOString().split('T')[0];
      const isDelegated = user?.delegation && user.delegation.expiresAt >= today && user.delegation.grantedRole;
      
      let approvalRoleStr = user?.role || "مستخدم";
      if (isDelegated) {
        userName = `${userName} (نيابة عن ${user.delegation.grantedByName})`;
        approvalRoleStr = `${user.role} (${user.delegation.grantedRole})`;
      }

      const payload: any = { 
        status: status === 'approved' || status === 'rejected' ? 'completed' : status,
        originalActionResult: status, 
        handledByUid: user?.uid,
        handledByName: userName,
        updatedAt: serverTimestamp(),
        auditTrail: arrayUnion({
          action: status === 'approved' ? 'اعتماد' : 'رفض',
          timestamp: new Date().toISOString(),
          userName: userName,
          role: approvalRoleStr,
          details: actionComments[id] || (status === 'approved' ? 'تم اعتماد الطلب' : 'تم رفض الطلب')
        })
      };
      
      const comment = actionComments[id];
      if (comment && comment.trim() !== '') {
        payload.managerComment = comment.trim();
      }

      if (status === 'approved') {
         const req = requests.find(r => r.id === id);
         if (req && req.data) {
           const currentDate = new Date().toLocaleDateString('en-GB');
           
           let signBookmark = "ManagerSign";
           let dateBookmark = "ManagerDate";

           const effectiveRoleToCheck = isDelegated ? user.delegation.grantedRole : (user?.role || '');

           if (effectiveRoleToCheck.includes('موظف')) {
             signBookmark = "AdminSign";
             dateBookmark = "AdminDate";
           } else if (effectiveRoleToCheck.includes('مراقب') || effectiveRoleToCheck.includes('رئيس قسم')) {
             signBookmark = "ControllerSign";
             dateBookmark = "ControllerDate";
           } else if (effectiveRoleToCheck.includes('مدير')) {
             signBookmark = "ManagerSign";
             dateBookmark = "ManagerDate";
           }

           payload[`data.${signBookmark}`] = user?.signatureBase64 || userName;
           payload[`data.${dateBookmark}`] = currentDate;
         }
      }

      await updateDoc(doc(db, 'form_requests', String(id)), payload);

      // Trigger live push notification to the original requester
      const req = requests.find(r => r.id === id);
      const originalRequester = req?.requesterId || req?.employeeId;
      if (originalRequester) {
        const arabicStatus = status === 'approved' ? 'مكتمل ومعتمد' : 'مرفوض';
        sendPushNotification({
          targetEmpId: String(originalRequester),
          title: status === 'approved' ? "تم اعتماد طلبك بنجاح" : "تم رفض طلبك",
          body: `نموذج (${req?.templateName || ''}) الخاص بك قد تم ${arabicStatus} من قبل (${userName}).`,
          actionUrl: "/inbox"
        }).catch(err => console.warn("FCM status update notification failed:", err));
      }
      
      try {
        await addDoc(collection(db, 'system_audit_logs'), {
          action: status === 'approved' ? 'APPROVE_FORM_REQUEST' : status === 'rejected' ? 'REJECT_FORM_REQUEST' : 'UPDATE_FORM_REQUEST',
          userName: user?.empName || 'Unknown',
          userEmail: user?.email || 'Unknown',
          userRole: user?.role || 'Unknown',
          userSection: user?.section || 'Unknown',
          userId: user?.empId || 'Unknown',
          requestId: id,
          timestamp: serverTimestamp(),
          description: `قام المستخدم ${status === 'approved' ? 'باعتماد' : status === 'rejected' ? 'برفض' : 'بتحديث'} الطلب`
        });
      } catch (err) {
        console.warn('Failed to log audit event', err);
      }
      
      setActionComments(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      fetchRequests();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `form_requests/${id}`);
    }
  };

  const deleteRequest = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'form_requests', String(id)));
      fetchRequests();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `form_requests/${id}`);
    }
  };

  const downloadFilledDoc = async (req: any) => {
    setDownloadingId(req.id);
    try {
      const templateDoc = await getDoc(doc(db, 'document_templates', String(req.templateId)));
      if (!templateDoc.exists()) throw new Error("القالب غير موجود");
      const template = templateDoc.data();
      if (!template.content) throw new Error("محتوى القالب فارغ");

      const binaryString = window.atob(template.content);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      let finalBlob = new Blob();
      const isExcel = template.name?.toLowerCase().endsWith('.xlsx');

      if (isExcel) {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(bytes.buffer);
        const worksheet = workbook.worksheets[0];
        
        Object.keys(req.data).forEach(ref => {
          const val = req.data[ref];
          if (val === undefined || val === null) return;
          
          if (/^[A-Z]+[0-9]+$/i.test(ref)) {
            try {
              let parsedVal = val;
              if (typeof val === 'string' && val.trim() !== '') {
                const isNum = /^[0-9]+(\.[0-9]+)?$/.test(val.trim());
                if (isNum) parsedVal = Number(val);
              }
              const cell = worksheet.getCell(ref);
              if (cell) cell.value = parsedVal;
            } catch (e) {
              console.warn(`Could not set cell ${ref}`, e);
            }
          }
        });

        if (workbook.calcProperties) {
          workbook.calcProperties.fullCalcOnLoad = true;
        }

        // Insert signature if available
        if (req.data.SignerSignatureBase64 && typeof req.data.SignerSignatureBase64 === "string" && req.data.SignerSignatureBase64.includes('base64,')) {
           try {
              const imageId = workbook.addImage({
                base64: req.data.SignerSignatureBase64.split(',')[1],
                extension: 'png',
              });
              worksheet.addImage(imageId, {
                tl: { col: 19, row: 32 },
                ext: { width: 140, height: 60 }
              });
           } catch(imgErr) { console.warn("Excel Image Injection Error", imgErr); }
        }

        const buf = await workbook.xlsx.writeBuffer();
        finalBlob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      } else {
        const PizZip = (await import('pizzip')).default;
        const zip = new PizZip(bytes.buffer);
        const engine = template.mappingEngine || 'bookmarks';

        if (engine === 'tags') {
          const Docxtemplater = (await import('docxtemplater')).default;
          const ImageModule = (await import('docxtemplater-image-module-free')).default;
          
          const imageBase64ToArrayBuffer = (base64: string) => {
            const binaryString = window.atob(base64.replace(/^data:image\/(png|jpg|jpeg);base64,/, ""));
            const len = binaryString.length;
            const bytesArray = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
                bytesArray[i] = binaryString.charCodeAt(i);
            }
            return bytesArray.buffer;
          };

          const imageOptions = {
              centered: false,
              getImage: function(tagValue: any) {
                  if (!tagValue || typeof tagValue !== 'string' || !tagValue.includes("base64,")) {
                      return new ArrayBuffer(0); 
                  }
                  try {
                      return imageBase64ToArrayBuffer(tagValue);
                  } catch (e) {
                      return new ArrayBuffer(0);
                  }
              },
              getSize: function(img: any, tagValue: any, tagName: any) {
                  return [150, 50]; 
              }
          };
          
          const imageModule = new ImageModule(imageOptions);

          const finalPayload: Record<string, any> = {};
          Object.keys(req.data).forEach((k) => {
            const rawData = req.data[k];
            let rawValue = String(rawData || '');
            
            if (rawValue.match(/^\d{4}-\d{2}-\d{2}$/)) {
                const parts = rawValue.split('-');
                rawValue = `${parts[2]}/${parts[1]}/${parts[0]}`;
            }

            if (k.includes('=')) {
              const pairs = k.trim().split(/\s+/);
              let selectedValues: string[] = [];
              if (Array.isArray(rawData)) {
                selectedValues = rawData.map(v => String(v).trim());
              } else if (rawData && typeof rawData === 'object') {
                selectedValues = Object.entries(rawData)
                  .filter(([_, isChecked]) => isChecked === true)
                  .map(([key]) => key.trim());
              } else if (typeof rawData === 'string') {
                selectedValues = rawData.split(',').map(v => v.trim());
              } else if (rawData) {
                selectedValues = [String(rawData).trim()];
              }

              pairs.forEach(pair => {
                const [placeholder, triggerValue] = pair.split('=');
                if (placeholder && triggerValue) {
                  const cleanTrigger = triggerValue.replace(/_/g, ' ').trim();
                  const isSelected = selectedValues.some(val => val === cleanTrigger || val.includes(cleanTrigger));
                  finalPayload[placeholder.trim()] = isSelected ? '☒' : '☐';
                }
              });
            } else if (k.includes(' ')) {
              const keys = k.trim().split(/\s+/);
              const segments = rawValue.split('-');
              keys.forEach((subKey, idx) => {
                finalPayload[subKey] = (segments[idx] !== undefined && segments[idx] !== null) ? String(segments[idx]) : "";
              });
            } else {
              finalPayload[k] = rawValue;
            }
          });

          try {
            const doc = new Docxtemplater(zip, {
              paragraphLoop: true,
              linebreaks: true,
              delimiters: { start: '{', end: '}' },
              modules: [imageModule]
            });
            
            doc.render(finalPayload);
          } catch (err: any) {
            console.warn("Docxtemplater parsing error:", err);
          }
        } else {
          // DOCX Bookmark approach
          const lowerVals: Record<string, any> = {};
          Object.keys(req.data).forEach(k => {
            const val = req.data[k];
            if (k.includes(' ')) {
              const keys = k.split(' ');
              const segments = (typeof val === 'string' ? val : String(val || "")).split('-');
              keys.forEach((subKey, idx) => {
                lowerVals[subKey.toLowerCase()] = segments[idx] || "";
              });
            } else {
              lowerVals[k.toLowerCase()] = val;
            }
          });
          
          let imageCounter = 1;

          Object.keys(zip.files).forEach(path => {
            if (!path.endsWith('.xml')) return;
            let xml = zip.files[path].asText();
            
            const startRegex = /<w:bookmarkStart[^>]*w:name="([^"]+)"[^>]*\/>/g;
            const endRegex = /<w:bookmarkEnd[^>]*\/>/g;
            
            const replacements: any[] = [];
            let match;
            while ((match = startRegex.exec(xml)) !== null) {
              const bName = match[1].toLowerCase();
              const val = lowerVals[bName];
              if (val === undefined || val === null || val === '') continue;

              endRegex.lastIndex = startRegex.lastIndex;
              const endMatch = endRegex.exec(xml);
              if (endMatch) {
                const isSignature = typeof val === "string" && val.startsWith("data:image/");
                if (isSignature) {
                    try {
                      const base64Data = val.includes(",") ? val.split(",")[1] : val;
                      const rId = `rIdSig${imageCounter++}_${Math.floor(Math.random() * 10000)}`;
                      const imgPath = `word/media/image_sig_${rId}.png`;

                      zip.file(imgPath, base64Data, { base64: true });

                      const relsPath = path.includes("/")
                        ? path.substring(0, path.lastIndexOf("/")) + "/_rels/" + path.substring(path.lastIndexOf("/") + 1) + ".rels"
                        : "word/_rels/document.xml.rels";

                      if (zip.files[relsPath]) {
                        let relsXml = zip.files[relsPath].asText();
                        if (!relsXml.includes(rId)) {
                          relsXml = relsXml.replace(
                            "</Relationships>",
                            `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image_sig_${rId}.png"/></Relationships>`,
                          );
                          zip.file(relsPath, relsXml);
                        }
                      }

                      const drawingXml = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1524000" cy="762000"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${imageCounter * 1000}" name="Signature ${imageCounter}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imageCounter * 1000}" name="Signature ${imageCounter}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="1524000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

                      replacements.push({
                        start: match.index + match[0].length,
                        end: endMatch.index,
                        text: drawingXml,
                      });
                    } catch(e) {
                        replacements.push({
                            start: match.index + match[0].length,
                            end: endMatch.index,
                            text: `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="ar-SA"/></w:rPr><w:t></w:t></w:r>`
                        });
                    }
                } else {
                    replacements.push({
                      start: match.index + match[0].length,
                      end: endMatch.index,
                      text: `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="ar-SA"/></w:rPr><w:t>${val}</w:t></w:r>`
                    });
                }
              }
            }

            for (let j = replacements.length - 1; j >= 0; j--) {
              const r = replacements[j];
              xml = xml.slice(0, r.start) + r.text + xml.slice(r.end);
            }
            zip.file(path, xml);
          });
        }
        
        finalBlob = zip.generate({ 
          type: 'blob', 
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' 
        });
      }
      
      saveAs(finalBlob, `${req.employeeName}_${template.name}`);
    } catch (err: any) {
       console.error("Download Error", err);
       alert("خطأ أثناء التحميل: " + err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleForward = async (reqId: string) => {
     const newManagerId = forwardInput[reqId];
     if (!newManagerId) { alert('الرجاء إدخال رقم المراقب أو المدير'); return; }
     try {
       const userName = user?.empId === '8842' ? 'مصمم النظام' : ((user?.employeeData as any)?.EmpName || user?.empName || user?.empId || "Unknown");
       await updateDoc(doc(db, 'form_requests', String(reqId)), { 
         managerId: newManagerId,
         targetUid: newManagerId,
         status: 'pending', // Revert to pending so it shows in requests lists properly
         forwardedFrom: user?.empId,
         updatedAt: serverTimestamp(),
         auditTrail: arrayUnion({
           action: "توجيه الطلب",
           timestamp: new Date().toISOString(),
           userName: userName,
           role: user?.role || "مستخدم",
           details: `تم توجيه الطلب للمسؤول صاحب الرقم الوظيفي: ${newManagerId}`
         })
       });

       // Trigger push notification to newly directed approver
       const req = requests.find(r => r.id === reqId);
       sendPushNotification({
         targetEmpId: String(newManagerId),
         title: "تم توجيه طلب جديد إليك",
         body: `نموذج (${req?.templateName || ''}) تم توجيهه بمصادقتك من قبل (${userName}).`,
         actionUrl: "/approvals"
       }).catch(err => console.warn("FCM forward notification failed:", err));

       setForwardInput(prev => ({...prev, [reqId]: ''}));
       alert('تم إعادة التوجيه بنجاح');
       fetchRequests();
     } catch (err: any) {
       handleFirestoreError(err, OperationType.UPDATE, `form_requests/${reqId}`);
     }
  };

  if (loading) return <div className="text-center p-8 text-[#94a3b8] animate-pulse">جاري تحميل الطلبات...</div>;

  return (
    <div className="space-y-6 animate-in fade-in duration-700" dir="rtl">
      <div className="bento-card border-[#fbbf24]/30 bg-[#fbbf24]/5">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-[#fbbf24]/20 rounded-lg"><FileText className="w-5 h-5 text-[#fbbf24]" /></div>
          <div>
            <h3 className="text-sm font-bold text-[#f8fafc]">النماذج الواردة للمصادقة</h3>
            <p className="text-[10px] text-[#94a3b8]">مراجعة النماذج المرسلة من الموظفين والموافقة عليها</p>
          </div>
        </div>

        {requests.length === 0 ? (
          <div className="text-center p-8 border border-dashed border-white/10 rounded-2xl text-[#94a3b8] text-xs">
            لا توجد طلبات واردة حالياً.
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map(req => (
              <div key={req.id} className="bg-black/40 border border-white/5 rounded-2xl p-4 hover:border-white/10 transition-colors">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#38bdf8]/20 flex items-center justify-center text-[#38bdf8] font-bold text-xs">
                      {req.requesterId}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#f8fafc]">{req.templateName}</h4>
                      <p className="text-[10px] text-[#94a3b8] font-mono mt-1">
                        مرسل من: {req.requesterId === '8842' ? 'مصمم النظام' : (req.requesterName || 'المسؤول المختص')} {req.forwardedFrom ? `(محول من ${req.forwardedFrom})` : ''} • {req.createdAt?.toDate?.()?.toLocaleString('en-GB') || ''}
                      </p>
                      <p className="text-[10px] text-[#94a3b8] mt-1">للموظف: {req.employeeName}</p>
                    </div>
                  </div>
                  
                  <div className="flex flex-col gap-3 w-full md:w-auto">
                    <div className="grid grid-cols-2 lg:flex lg:flex-wrap items-stretch lg:items-center gap-2 justify-start lg:justify-end w-full md:w-auto">
                      {req.status === 'pending' && (
                        <div className="flex bg-black/50 border border-white/10 rounded-lg overflow-hidden col-span-2 lg:w-auto justify-between">
                          <input 
                            type="text" 
                            placeholder="توجيه لمراقب/مدير (ادخل الرقم)" 
                            value={forwardInput[req.id] || ''}
                            onChange={e => setForwardInput(prev => ({...prev, [req.id]: e.target.value}))}
                            className="bg-transparent border-none text-[10px] px-3 py-1 outline-none text-white w-full lg:w-48"
                          />
                          <button 
                            onClick={() => handleForward(req.id)}
                            className="bg-[#38bdf8]/20 hover:bg-[#38bdf8]/30 text-[#38bdf8] px-3 py-1 text-[10px] transition-colors border-r border-white/10 shrink-0"
                          >
                            <Send className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      
                      <button
                        onClick={() => downloadFilledDoc(req)}
                        disabled={downloadingId === req.id}
                        className={`flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-[10px] transition-colors w-full lg:w-auto ${
                          downloadingId === req.id 
                            ? 'bg-blue-500/20 text-blue-300' 
                            : 'bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 border border-blue-500/20'
                        }`}
                      >
                        <Download className={downloadingId === req.id ? 'w-3 h-3 animate-bounce' : 'w-3 h-3'} />
                        تنزيل معبأ
                      </button>

                      <button 
                        onClick={() => deleteRequest(req.id)}
                        className="flex items-center justify-center gap-2 px-3 py-1.5 bg-red-800/20 text-red-400 hover:bg-red-800/40 border border-red-500/20 rounded-lg text-[10px] transition-colors w-full lg:w-auto"
                      >
                        <Trash2 className="w-3 h-3" /> حذف
                      </button>

                      {(req.status === 'completed' && req.handledByUid && req.handledByUid !== user?.uid) ? (
                        <div className="flex items-center justify-center gap-2 px-3 py-1.5 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-lg text-[10px] col-span-2 lg:col-span-1">
                           <UserCheck className="w-3 h-3" />
                           تمت الاستجابة بواسطة: {req.handledByName || 'زميل'}
                        </div>
                      ) : (req.status === 'pending' || req.status === 'forwarded') ? (
                        <>
                          <button 
                            onClick={() => setPreviewReq(req)}
                            className="flex items-center justify-center gap-2 px-3 py-1.5 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 border border-blue-500/20 rounded-lg text-[10px] transition-colors w-full lg:w-auto"
                          >
                            <FileText className="w-3 h-3" /> معاينة واعتماد
                          </button>
                          <button 
                            onClick={() => updateStatus(req.id, 'rejected')}
                            className="flex items-center justify-center gap-2 px-3 py-1.5 bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20 rounded-lg text-[10px] transition-colors w-full lg:w-auto"
                          >
                            <XCircle className="w-3 h-3" /> رفض
                          </button>
                        </>
                      ) : (req.status === 'completed' || req.status === 'approved') ? (
                        <span className="px-3 py-1 bg-green-500/10 text-green-500 rounded-lg text-[10px] border border-green-500/20 flex items-center justify-center gap-1 col-span-2 lg:col-span-1 w-full lg:w-auto">
                          <CheckCircle className="w-3 h-3" /> {req.originalActionResult === 'rejected' ? 'مرفوض' : 'معتمد'} 
                          {req.handledByName && ` (${req.handledByName})`}
                        </span>
                      ) : (
                        <span className="px-3 py-1 bg-red-500/10 text-red-500 rounded-lg text-[10px] border border-red-500/20 flex items-center justify-center gap-1 col-span-2 lg:col-span-1 w-full lg:w-auto">
                          <XCircle className="w-3 h-3" /> مرفوض
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                
                {req.status === 'pending' ? (
                  <div className="mt-4 pt-4 border-t border-white/5">
                    <label className="block text-[10px] text-[#94a3b8] mb-1 font-bold">إضافة تعليق (اختياري)</label>
                    <textarea 
                      placeholder="اكتب ملاحظاتك أو سبب الرفض هنا..."
                      value={actionComments[req.id] || ''}
                      onChange={e => setActionComments(prev => ({...prev, [req.id]: e.target.value}))}
                      className="w-full bg-black/30 border border-white/10 rounded-lg py-2 px-3 text-xs outline-none focus:border-[#38bdf8]/50 focus:bg-black/50 transition-all text-white resize-none"
                      rows={2}
                    />
                  </div>
                ) : req.managerComment ? (
                  <div className="mt-4 pt-4 border-t border-white/5">
                     <p className="text-[10px] text-[#94a3b8] mb-1 font-bold">تعليق الإدارة المُرسل:</p>
                     <div className="bg-black/20 p-2 rounded-lg text-xs text-white border border-white/5">
                        {req.managerComment}
                     </div>
                  </div>
                ) : null}
                
                <AuditTrailTimeline auditTrail={req.auditTrail} />
              </div>
            ))}
          </div>
        )}
      </div>

      {previewReq && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e293b] border border-[#38bdf8]/30 rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="p-4 border-b border-white/10 flex justify-between items-center bg-black/20">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#38bdf8]" />
                معاينة الطلب: {previewReq.templateName}
              </h3>
              <button 
                onClick={() => setPreviewReq(null)}
                className="p-1 hover:bg-white/10 rounded-lg text-slate-400 hover:text-white transition-colors"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
              <div className="space-y-6">
                <div className="bg-black/20 p-4 rounded-xl border border-white/5">
                  <h4 className="text-sm font-bold text-[#38bdf8] mb-3 border-b border-white/5 pb-2">تفاصيل الطلب</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-1">صاحب الطلب</span>
                      <span className="text-sm text-white font-medium">{previewReq.employeeName}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-1">تاريخ الطلب</span>
                      <span className="text-sm text-white font-medium">{previewReq.createdAt?.toDate?.()?.toLocaleString('ar-SA') || '---'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-black/20 p-4 rounded-xl border border-white/5 relative">
                  <h4 className="text-sm font-bold text-emerald-400 mb-3 border-b border-white/5 pb-2">البيانات المدخلة (Payload)</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
                    {(() => {
                      const reqTemplate = templates.find(t => t.id === previewReq.templateId);
                      const targetToLabel: Record<string, string> = {};
                      if (reqTemplate?.schema) {
                        reqTemplate.schema.forEach((field: any) => {
                          if (field.targetRef) {
                            targetToLabel[field.targetRef] = field.label || field.placeholder || field.targetRef;
                          }
                        });
                      }

                      const dataSource = previewReq.previewSummary || previewReq.formData || previewReq.data;
                      if (!dataSource) return null;
                      
                      return Object.keys(dataSource).filter(k => {
                        const lowerK = k.toLowerCase();
                        const upperK = k.toUpperCase();
                        
                        // Strict kill list
                        const killList = ['_date', '_level', 'currentuser', 'role', 'empsection', 'blace_born', 'date_born', 'cert_date', 'last_promotion_date', 'passport', 'qualification', 'degree', 'employment_type', 'signature', 'id', 'uid'];
                        if (killList.some(ignored => lowerK.includes(ignored))) return false;

                        // Whitelist core DB keys
                        const whitelist = ['EMPNAME', 'EMPID', 'EMPNO', 'JOB_TITLE_NO', 'EMPJOB', 'EMPDEPT', 'NAME', 'JOBTITLE', 'الإدارة', 'القسم'];
                        if (whitelist.includes(upperK) || whitelist.includes(k)) return true;

                        // Keep if mapped in template
                        if (targetToLabel[k]) return true;

                        // Hide unknown excel / comma targets if not mapped
                        const isCellOrComma = k.includes(',') || /^[A-Z]{1,2}\d+$/.test(k);
                        if (isCellOrComma && !targetToLabel[k] && !previewReq.formData && !previewReq.previewSummary) {
                           return false;
                        }

                        // Keep Arabic keys
                        const hasArabic = /[\u0600-\u06FF]/.test(k);
                        if (hasArabic) return true;

                        // Exclude UUIDs / Very long machine strings 
                        const isUUIDOrLongSystemKey = /^[a-zA-Z0-9-]{25,}$/.test(k);
                        if (isUUIDOrLongSystemKey) return false;

                        // Exclude DB all-caps noise (unless whitelisted or arabic)
                        const isAllCapsDBKey = /^[A-Z_]+$/.test(k);
                        if (isAllCapsDBKey) return false;

                        return true;
                      }).map((key) => {
                        const value = dataSource[key];
                        let rawLabel = targetToLabel[key] || key;
                        const labelMap: Record<string, string> = {
                          EMPNAME: 'اسم الموظف',
                          NAME: 'اسم الموظف',
                          EMPJOB: 'الوظيفة',
                          JOBTITLE: 'الوظيفة',
                          EMPDEPT: 'الإدارة',
                          'الإدارة': 'الإدارة',
                          EMPID: 'الرقم الوظيفي',
                          EMPNO: 'الرقم الوظيفي',
                          JOB_TITLE_NO: 'الرقم الوظيفي',
                          'القسم': 'القسم'
                        };
                        const displayLabel = labelMap[rawLabel.toUpperCase()] || labelMap[rawLabel] || rawLabel;
                        
                        let displayValue: React.ReactNode = '---';
                        
                        // Excel Serial Date Formatting
                        const isPotentialExcelDate = (typeof value === 'number' || (typeof value === 'string' && /^\d{5}(\.\d+)?$/.test(value)));
                        const numVal = Number(value);
                        const isNotIdField = !key.toUpperCase().includes('EMP') && !key.toUpperCase().includes('ID') && !key.toUpperCase().includes('NO');
                        
                        if (isPotentialExcelDate && numVal > 30000 && numVal < 75000 && isNotIdField) {
                           const d = new Date(Math.round((numVal - 25569) * 86400 * 1000));
                           displayValue = d.toLocaleDateString('en-GB');
                        } else if (typeof value === 'boolean') {
                           displayValue = value ? 'نعم' : 'لا';
                        } else if (Array.isArray(value)) {
                           displayValue = value.join('، ');
                        } else if (typeof value === 'string') {
                          if (value.startsWith('data:image')) {
                            displayValue = <span className="text-blue-500 font-bold">[تم إرفاق توقيع إلكتروني]</span>;
                          } else if (value.length > 300) {
                            displayValue = <span title={value}>{value.substring(0, 300)}...</span>;
                          } else {
                            displayValue = value;
                          }
                        } else if (value !== undefined && value !== null) {
                          displayValue = value.toString();
                        }

                        return (
                          <div key={key} className="bg-black/40 p-2.5 rounded-lg border border-white/5 overflow-hidden">
                            <span className="block text-[9px] text-[#38bdf8] mb-1 font-mono uppercase tracking-wider">{displayLabel}</span>
                            <span className="text-xs text-slate-300 break-words whitespace-pre-wrap block" dir="auto">{displayValue}</span>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              </div>
            </div>
            
            <div className="p-4 border-t border-white/10 bg-black/40 flex justify-end gap-3">
              <button 
                onClick={() => setPreviewReq(null)}
                className="px-4 py-2 text-sm text-slate-400 hover:bg-white/5 rounded-xl transition-colors border border-transparent hover:border-white/10"
              >
                إلغاء
              </button>
              <button 
                onClick={() => {
                  updateStatus(previewReq.id, 'approved');
                  setPreviewReq(null);
                }}
                className="px-6 py-2 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white text-sm font-bold rounded-xl shadow-lg shadow-emerald-500/20 transition-all active:scale-95 flex items-center gap-2"
              >
                <CheckCircle className="w-4 h-4" /> 
                تأكيد واعتماد الطلب
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
