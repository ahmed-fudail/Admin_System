# 🏗️ خطة الحل الجذري الشامل — الإصدار 3.0

**التاريخ:** أبريل 2026 | **يشمل:** صلاحيات Firestore + استيراد Excel + معاينة الملفات وحذفها

---

## 📐 المبدأ المعماري الجديد

> **القاعدة الذهبية:** المتصفح لا يكتب أبداً في Firestore مباشرة عند رفع ملفات ضخمة.
> كل عملية حساسة (استيراد Excel، حذف مستند) تمر عبر **Cloud Function وسيطة** تملك صلاحيات مطلقة (Admin SDK).

```
المتصفح → Cloud Function (Admin SDK) → Firestore
   ↑                ↑
لا قواعد        التحقق مرة واحدة
تتدخل هنا       من الهوية فقط
```

---

## المرحلة 1 — Custom Claims (حل مشكلة الجلسة والصلاحيات)

### Cloud Function: ضخ الدور داخل التوكن

```typescript
// functions/src/setUserClaims.ts
import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';

export const setUserClaims = functions.https.onCall(async (data, context) => {
  // فقط Super Admin يستطيع استدعاء هذه الدالة
  if (context.auth?.token?.role !== 'super_admin') {
    throw new functions.https.HttpsError('permission-denied', 'غير مخوّل');
  }

  const { uid, role, department } = data;
  const dept = normalizeDept(department);

  await admin.auth().setCustomUserClaims(uid, { role, dept });
  await admin.firestore().collection('system_roles').doc(uid).set(
    { role, dept, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  return { success: true };
});

// دالة التوحيد المركزية
function normalizeDept(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ه\b/gu, 'ة')   // تاء مربوطة
    .replace(/[أإآ]/gu, 'ا'); // توحيد الألف
}
```

### قراءة الدور من التوكن في React (بدون استعلام Firestore)

```typescript
// hooks/useAuthRole.ts
import { onAuthStateChanged, getIdTokenResult } from 'firebase/auth';

export function useAuthRole() {
  const [auth, setAuth] = useState({ role: 'user', dept: null, isLoading: true });

  useEffect(() => {
    return onAuthStateChanged(firebaseAuth, async (user) => {
      if (!user) return setAuth({ role: 'user', dept: null, isLoading: false });

      // ✅ الدور في التوكن — لا استعلام لـ Firestore
      const token = await getIdTokenResult(user, true);
      setAuth({
        uid:       user.uid,
        email:     user.email,
        role:      token.claims.role  ?? 'user',
        dept:      token.claims.dept  ?? null,
        isLoading: false,
      });
    });
  }, []);

  return auth;
}
```

---

## المرحلة 2 — Cloud Function لاستيراد Excel (الحل الجذري)

### لماذا هذا هو الحل الوحيد الصحيح؟
كل استيراد مباشر من المتصفح يُشغّل قواعد Firestore مرة لكل موظف.
ملف 400 موظف = 400 استدعاء `get()` في ثانية واحدة = Quota Exceeded = `Missing permissions`.

```typescript
// functions/src/importEmployees.ts
export const importEmployees = functions
  .runWith({ timeoutSeconds: 300, memory: '512MB' })
  .https.onCall(async (data, context) => {

    // 1. التحقق من الهوية مرة واحدة فقط
    if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'يجب تسجيل الدخول');

    const callerRole = context.auth.token.role;
    const callerDept = context.auth.token.dept as string;
    const { rows }: { rows: EmployeeRow[] } = data;

    // 2. تصفية وتوحيد البيانات
    const processed: EmployeeRow[] = [];
    const rejected: { row: number; reason: string }[] = [];

    rows.forEach((row, index) => {
      const dept = normalizeDept(row.EmpSection ?? row.EmpDept ?? '');

      // مدير القسم لا يستطيع تعديل موظفين خارج قسمه
      if (callerRole === 'dept_admin' && dept !== callerDept) {
        rejected.push({ row: index + 2, reason: `قسم غير مخوّل: ${dept}` });
        return; // تجاهل هذا السطر فقط، لا إيقاف الكل
      }

      processed.push({ ...row, EmpSection: dept, EmpDept: dept });
    });

    // 3. الكتابة بـ Admin SDK — تتجاوز قواعد Firestore تماماً
    const db = admin.firestore();
    const CHUNK_SIZE = 400; // حد Firebase للـ batch

    for (let i = 0; i < processed.length; i += CHUNK_SIZE) {
      const batch = db.batch();
      processed.slice(i, i + CHUNK_SIZE).forEach(emp => {
        const ref = db.collection('employees_master').doc(emp.EmpID);
        batch.set(ref, {
          ...emp,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedBy: context.auth!.uid,
        }, { merge: true });
      });
      await batch.commit();
    }

    return {
      success:  true,
      imported: processed.length,
      rejected: rejected.length,
      details:  rejected, // يُعرض للمشرف في الواجهة
    };
  });
```

### استدعاء الدالة من React

```typescript
// في AdminDataTools.tsx
import { getFunctions, httpsCallable } from 'firebase/functions';

const importEmployees = httpsCallable(getFunctions(), 'importEmployees');

const handleExcelUpload = async (rows: EmployeeRow[]) => {
  setStatus({ loading: true, message: `جاري رفع ${rows.length} موظف...` });

  try {
    const result = await importEmployees({ rows });
    const { imported, rejected, details } = result.data as ImportResult;

    setStatus({
      loading: false,
      message: `✅ تم استيراد ${imported} موظف`,
      warnings: rejected > 0
        ? `⚠️ تم تجاهل ${rejected} سطر — ${details.map(d => `صف ${d.row}: ${d.reason}`).join(' | ')}`
        : null,
    });
  } catch (err) {
    setStatus({ loading: false, message: `❌ فشل الاستيراد: ${err.message}` });
  }
};
```

---

## المرحلة 3 — معاينة الملفات وحذفها (الميزة الجديدة)

### 3.1 هيكل التخزين في Firebase Storage

```
Firebase Storage
└── departments/
    ├── المصفاة/
    │   ├── reports/
    │   │   └── {fileId}_{fileName}
    │   └── excel/
    │       └── {fileId}_{fileName}
    ├── معمل_الغاز/
    │   └── reports/
    └── ...

Firestore: file_metadata/{fileId}
  {
    name:         "تقرير_مارس.pdf",
    storagePath:  "departments/المصفاة/reports/abc123_تقرير_مارس.pdf",
    dept:         "المصفاة",
    uploadedBy:   "uid_of_uploader",
    uploadedAt:   Timestamp,
    size:         204800,
    type:         "pdf" | "excel" | "image",
    allowPreview: true
  }
```

### 3.2 قواعد Firestore للملفات

```javascript
// Firestore Rules — file_metadata
match /file_metadata/{fileId} {
  // مدير النظام يرى كل الملفات
  // مدير القسم يرى ملفات قسمه فقط
  allow read: if isSuperAdmin()
              || isDeptAdmin(resource.data.dept);

  // الرفع: مدير النظام أو مدير القسم المعني
  allow create: if isSuperAdmin()
                || (isDeptAdmin(request.resource.data.dept)
                    && request.resource.data.dept == request.auth.token.dept);

  // الحذف: مدير النظام فقط أو من رفع الملف
  allow delete: if isSuperAdmin()
                || (resource.data.uploadedBy == request.auth.uid);
}

// قواعد Storage — نفس المنطق
match /departments/{dept}/{allPaths=**} {
  allow read:  if isSuperAdmin() || isDeptAdmin(dept);
  allow write: if isSuperAdmin() || isDeptAdmin(dept);
  allow delete: if isSuperAdmin();
}
```

### 3.3 Cloud Function لحذف الملف بأمان

```typescript
// functions/src/deleteFile.ts
export const deleteFile = functions.https.onCall(async (data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'يجب تسجيل الدخول');

  const { fileId } = data;
  const db    = admin.firestore();
  const store = admin.storage().bucket();

  // جلب بيانات الملف
  const fileDoc = await db.collection('file_metadata').doc(fileId).get();
  if (!fileDoc.exists) throw new functions.https.HttpsError('not-found', 'الملف غير موجود');

  const file     = fileDoc.data()!;
  const callerRole = context.auth.token.role;
  const callerDept = context.auth.token.dept;

  // التحقق من الصلاحية
  const canDelete =
    callerRole === 'super_admin' ||
    (callerRole === 'dept_admin' && file.dept === callerDept) ||
    file.uploadedBy === context.auth.uid;

  if (!canDelete) throw new functions.https.HttpsError('permission-denied', 'لا تملك صلاحية حذف هذا الملف');

  // الحذف المزدوج: Storage + Firestore
  await store.file(file.storagePath).delete();
  await db.collection('file_metadata').doc(fileId).delete();

  return { success: true, deletedFile: file.name };
});
```

### 3.4 مكون معاينة الملفات `FileManagerPanel.tsx`
(الکود متوفر في المصدر)

---

## المرحلة 4 — Firestore Rules النهائية (نظيفة وبلا get())

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ✅ كل الصلاحيات من التوكن — لا get() مطلقاً
    function role()         { return request.auth.token.get('role', 'user'); }
    function dept()         { return request.auth.token.get('dept', ''); }
    function isSuperAdmin() { return role() == 'super_admin'; }
    function isDeptAdmin(d) { return role() == 'dept_admin' && dept() == d; }
    function isSignedIn()   { return request.auth != null; }

    match /employees_master/{docId} {
      allow read:   if isSuperAdmin() || isDeptAdmin(resource.data.EmpSection);
      allow write:  if isSuperAdmin();  // الكتابة عبر Cloud Function فقط
      allow delete: if isSuperAdmin();
    }

    match /file_metadata/{fileId} {
      allow read:   if isSuperAdmin() || isDeptAdmin(resource.data.dept);
      allow create: if isSuperAdmin()
                    || (isDeptAdmin(request.resource.data.dept)
                        && request.resource.data.uploadedBy == request.auth.uid);
      allow delete: if isSuperAdmin()
                    || resource.data.uploadedBy == request.auth.uid;
    }

    match /system_roles/{uid} {
      allow read:  if isSuperAdmin() || request.auth.uid == uid;
      allow write: if isSuperAdmin();
    }

    match /templates/{docId} {
      allow read:   if isSignedIn();
      allow write:  if isSuperAdmin();
      allow delete: if isSuperAdmin();
    }
  }
}
```

---

## 📋 خارطة التنفيذ النهائية

| # | المهمة | يحل | الجهد |
|---|--------|-----|-------|
| 1 | Cloud Function: `setUserClaims` | مشكلة الجلسة + الصلاحيات | 3 ساعات |
| 2 | Cloud Function: `importEmployees` | فشل استيراد Excel نهائياً | 4 ساعات |
| 3 | Cloud Function: `deleteFile` | حذف آمن بلا IFrame issues | 2 ساعة |
| 4 | تحديث `useAuthRole` لقراءة التوكن | استعادة الجلسة فورياً | 1 ساعة |
| 5 | Firestore Rules بلا `get()` | إلغاء Quota timeout | 1 ساعة |
| 6 | `FileManagerPanel` كامل | معاينة + حذف الملفات | 5 ساعات |
| 7 | `constants/departments.ts` | توحيد أسماء الأقسام | 1 ساعة |
