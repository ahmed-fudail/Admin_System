# Project Architecture & Logic

## 1. Role-Based Access Control (RBAC)
The application uses a hybrid RBAC system based on the `system_roles` collection and employee identifiers.

*   **Frontend Role Verification (Strict Rule):** NEVER use strict equality (`===`) when checking user roles for UI rendering or navigation visibility (e.g., NEVER do `user.role === 'مراقب'`). Because roles in this system are dynamically concatenated with department names (e.g., `'مراقب المصفاة'`, `'موظف وحدة إدارية - المصفاة'`), you MUST always use the string `.includes()` method for authorization checks. 
    *   *Example:* `const canViewArchive = user.role?.includes('مراقب') || user.role?.includes('مدير');`
*   **Super Admin (Global):** Full access to all system features, including global user management, template deletion, and data tools. Identified by `empId === '8842'`, specific email, or role `Super Admin`.
*   **Department Manager (مدير):** Umbrella access to their assigned department and sub-departments.
    *   *Special Case:* If the manager's section is **"التصنيع"**, they have visibility over: "التصنيع", "المصفاة", "معمل الغاز", and "الميثانول".
*   **Unit Admin / Supervisor (مراقب / وحدة إدارية):** Managed access restricted to their exact matching `section`.
*   **Regular Employee (موظف):** Self-service access only. Can view their own records, fill public templates, and save drafts.

## 2. Form Auto-Fill & Draft System
To improve user experience, the system supports persistent drafts for dynamic forms.
*   **Storage:** Drafts are stored in the `employee_form_data` collection.
*   **Keying:** Document IDs are formatted as `{empId}_{templateId}` to allow unique drafts per user per form.
*   **Behavior:** 
    *   **Save Draft:** Users can click "حفظ كمسودة" at any time to preserve current inputs.
    *   **Auto-Fill:** When any form is opened, the system automatically queries `employee_form_data`. If a match exists, the form fields are pre-populated with the saved values.

## 3. Signature & Signer Profiles
*   **Storage:** Managed in `user_signer_profiles`.
*   **Data:** Stores `SignerName`, `SignerJob`, `SignerPhone`, and a Base64 string of the digital signature.
*   **Injection:** During document generation (DOCX/XLSX), the system injects these values into the reserved bookmarks or cells (e.g., cell `T33` in Travel Forms).
