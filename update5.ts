import fs from "fs";

let content = fs.readFileSync("src/components/AppraisalsTab.tsx", "utf-8");

const importTarget = `import { Search, Plus, Trash2, CheckCircle, FileText, User } from 'lucide-react';`;
const importReplace = `import { Search, Plus, Trash2, CheckCircle, FileText, User } from 'lucide-react';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';`;

content = content.replace(importTarget, importReplace);

const generateTarget = `const response = await fetch('/api/graph/convert-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: payload,
          templateBase64: templateBase64
        })
      });`;

const generateReplace = `const base64ToArrayBuffer = (b64: string) => {
        const binaryString = window.atob(b64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes.buffer;
      };

      const zip = new PizZip(base64ToArrayBuffer(templateBase64));

      // Docxtemplater pass
      try {
        const doc = new Docxtemplater(zip, {
          paragraphLoop: true,
          linebreaks: true,
        });
        doc.render(payload);
      } catch (err) {
        console.warn("Docxtemplater ignore mapping:", err);
      }

      // Bookmarks pass
      const lowerVals: Record<string, any> = {};
      Object.keys(payload).forEach((k) => (lowerVals[k.toLowerCase()] = payload[k]));

      Object.keys(zip.files).forEach((path) => {
        if (!path.endsWith(".xml")) return;
        let xml = zip.files[path].asText();

        const bookmarkRegex = /<w:bookmarkStart[^>]*w:name="([^"]+)"[^>]*\\/>/g;
        const endRegex = /<w:bookmarkEnd[^>]*\\/>/g;

        const replacements = [];
        let match;
        while ((match = bookmarkRegex.exec(xml)) !== null) {
          const bName = match[1].toLowerCase();
          const val = lowerVals[bName];
          if (val === undefined || val === null || val === "") continue;

          endRegex.lastIndex = bookmarkRegex.lastIndex;
          const endMatch = endRegex.exec(xml);
          if (endMatch) {
            if (typeof val === "string" || typeof val === "number") {
              replacements.push({
                start: match.index + match[0].length,
                end: endMatch.index,
                text: \`<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="ar-SA"/></w:rPr><w:t>\${val}</w:t></w:r>\`,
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

      const finalBlob = zip.generate({
        type: "blob",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });

      const buffer = await finalBlob.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buffer);
      const len = bytes.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const finalBase64 = window.btoa(binary);

      const response = await fetch('/api/graph/convert-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: finalBase64,
          extension: "docx",
          targetEmail: selectedEmp.officialEmail || "test@example.com"
        })
      });`;

content = content.replace(generateTarget, generateReplace);
fs.writeFileSync("src/components/AppraisalsTab.tsx", content);
