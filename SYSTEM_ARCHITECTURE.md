# SOC-ERP System Documentation (SirteFlow)

# Security & Infrastructure Rules
CRITICAL RULE: The file 'firestore.rules' is managed manually on the Firebase Server. Do NOT generate, modify, overwrite, or deploy 'firestore.rules' under any circumstances during future updates. Treat Firestore rules as a read-only dependency.

## 1. System Overview
**SOC-ERP** is a comprehensive administrative and human resources management system designed specifically for the **Sirte Oil & Gas Production and Manufacturing Company**. The system streamlines employee data management, document generation, and administrative workflows with a focus on department-level security and auditability.

---

## 2. Technical Stack
- **Frontend**: React 19 (TypeScript) + Vite
- **Styling**: Tailwind CSS 4.0
- **Animations**: Motion (framer-motion)
- **State Management**: Zustand
- **Backend (Serverless)**: Firebase (Auth & Firestore)
- **Backend (Node.js)**: Express (Proxy for sensitive admin operations, Microsoft API proxying, and Firebase Admin SDK tasks such as password resets `getAuth()`)
- **Data Handling**:
    - `xlsx`: Excel file processing and data extraction.
    - `docxtemplater` & `pizzip`: Bookmark-based Word document generation.
    - `lucide-react`: System iconography.

---

## 3. Database Architecture (Firestore)

### 3.1 Collections Detail
The system utilizes a NoSQL structure centered around the following collections:

| Collection Name | Purpose | Document ID |
| :--- | :--- | :--- |
| `employees_master` | Primary repository for all employee records. | Employee ID (String) |
| `system_roles` | Stores system access permissions and session meta. | Employee ID (String) |
| `document_templates` | Stores Base64 encoded Word templates. | Auto-generated UUID |
| `forms_hr_travel` | Transactions for travel and leave requests. | Form ID |
| `system_archive` | Immutable audit trail for administrative actions. | Auto-generated UUID |
| `password_reset_requests` | Queue for employee password assistance. | Auto-generated UUID |

### 3.2 Data Entities
- **Employee**: Contains standard HR fields (`EmpName`, `EmpSection`, `EmpJob`) plus any dynamic fields imported from Excel.
- **SystemRole**: Links an Employee ID to a technical role (e.g., `Super Admin`, `مراقب المصفاة`).
- **ArchiveEntry**: Logs who did what, when, and for which department.

---

## 4. Role-Based Access Control (RBAC)

### 4.1 Role Hierarchy
The system enforces a strict hierarchical permission model based on roles:

1. **Super Admin / مدير النظام**:
   - Full bypass of department filters.
   - Access to Role Management, Template management, and full System Archive.
   - Can upload/update data for all departments.

2. **Department Admin (وحدة إدارية) / Supervisor (مراقب)**:
   - **Data Visibility**: restricted to employees matching their specific department keyword (e.g., "المصفاة").
   - Can generate documents for their department.
   - Can upload Excel data (automatically coerced to their department to maintain integrity).

3. **Standard Employee (موظف)**:
   - Personal Portal access.
   - Can view personal documents and submit requests (if enabled).

### 4.2 Security Rules (Firestore)
- **Identity Safety**: Employee IDs are derived from the authenticated email prefix (e.g., `8842@sirte.com` -> `8842`).
- **Department Isolation**: `allow read` and `allow write` operations in `employees_master` are gated by whether the target document's `EmpSection` matches the accessor's authorized `section`.
- **Immutability**: `system_archive` entries can only be created by authenticated users and cannot be updated or deleted.

---

## 5. Core Operational Modules

### 5.1 Excel Import Logic
The import tool features a recursive mapping algorithm:
- **Dynamic Mapping**: Automatically identifies columns like "رقم التوظيف", "ID", or "المستخدم" to identify the primary key.
- **Department Normalization**: Uses `normalizeDept` utility to handle Arabic character variation (ه vs ة) and ensure data consistency across "المصفاة", "الميثانول", and "معمل الغاز".
- **Access Integrity**: If a non-global admin uploads a file, the system **forces** the `EmpSection` field of every record to match the admin's authorized department, preventing unauthorized cross-department data poisoning.

### 5.2 Document Generation
- Uses **Bookmark Anchoring**: The system loads Word files (`.docx`) and injects employee data into predefined placeholders (e.g., `{EmpName}`, `{EmpID}`).
- **Binary Processing**: Templates are stored as Base64 strings to ensure compatibility with Firestore environment limits.
- **File Previews & PDF Rendering**: All document previews and conversions to PDF rely exclusively on a backend proxy via Microsoft Graph API integration within `server.ts`. Client-side conversion tools are forbidden to prevent CORS and resource issues.

### 5.3 Audit Trail (Archive)
Every sensitive action:
- `رفع بيانات` (Data Upload)
- `إصدار نموذج` (Form Issuance)
- `تحديث كلمة مرور` (Password Reset)
Is logged with a timestamp, user ID, and department context for accountability.

---

## 6. System Rules & Constraints
1. **Case-Insensitive ID Mapping**: All lookups for employee IDs are trimmed and normalized.
2. **Safe Fallback**: If a user has no defined role, they default to `Standard Employee`.
3. **Session Auto-Restoration**: App state automatically fetches role data upon login to ensure UI components reflect authorized capabilities immediately.
4. **Primary Color Identity**:
   - Primary: `#fbbf24` (Amber/Yellow)
   - Accent (System): `#38bdf8` (Sky Blue)
   - Background: Anthracite Dark Mode theme.

---

## 7. Future Expansion
The architecture is designed to support:
- Automated Leave Balance calculation.
- Digital Signature integration into generated documents.
- Real-time notifications via Firebase Cloud Messaging.
