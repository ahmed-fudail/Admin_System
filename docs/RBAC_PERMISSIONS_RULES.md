# SirteFlow RBAC & Role Mapping Guidelines

> **⚠️ CRITICAL WARNING FOR AI AGENTS:**
> This document contains the exact string matching logic and aliases required for the Role-Based Access Control (RBAC) system to function correctly. DO NOT modify role checks without consulting these rules.

## 1. Exact Database Strings vs. UI Toggles

The database (Firestore) contains context-specific roles (which include department names), while the UI configuration toggles use generic names. Our permission logic MUST bridge these dynamically.

*   **Regular Employee**
    *   **DB String:** `"موظف"` (Exact match)
    *   **UI Mapping:** Uses the `allowSelfService` boolean toggle.

*   **Admin Unit (Coordinators)**
    *   **DB String:** Examples: `"موظف وحدة إدارية - المصفاة"`, `"موظف وحدة إدارية - الميثانول"`
    *   **UI Toggle:** `"موظف وحدة إدارية"`
    *   **Logic:** Use `.includes('موظف وحدة إدارية')` to match the base string.

*   **Supervisor (Department Heads)**
    *   **DB String:** Examples: `"مراقب الميثانول"`, `"مراقب المصفاة"`
    *   **UI Toggle:** `"مراقب قسم"`
    *   **Logic:** MUST use Smart Alias Mapping. If UI says `"مراقب قسم"`, check if the user's role `.includes('مراقب')`.

*   **Manager (Plant / Operations Managers)**
    *   **DB String:** `"مدير"` (or occasionally names with suffixes)
    *   **UI Toggle:** `"مدير تصنيع"`
    *   **Logic:** MUST use Smart Alias Mapping. If UI says `"مدير تصنيع"`, check if the user's role `.includes('مدير')`.

*   **Administrators**
    *   **DB String:** Contains `"admin"` (case-insensitive)
    *   **Logic:** Always grant global access if `role.toLowerCase().includes('admin')`.

## 2. Template Visibility Logic (`src/lib/permissions.ts`)

When rendering lists of templates (e.g., in `Dashboard.tsx` or `AdminDataTools.tsx`), you MUST ALWAYS use the centralized `isTemplateVisible` utility function. 

Never recreate the filtering loop manually.

```typescript
// The order of evaluation MUST be:
// 1. Master Kill-Switch (masterVisibility === false -> deny)
// 2. Admin Check (includes 'admin' -> allow)
// 3. Regular Employee Check (role === 'موظف' -> check allowSelfService)
// 4. Advanced Role Check (use array.some() with SMART ALIAS MAPPING for 'مراقب قسم' and 'مدير تصنيع')
```

## 3. Strict Kill-Switches

*   **`masterVisibility`:** If explicitly set to `false`, the template is hidden from EVERYONE, including admins. 
*   **`allowSelfService`:** Only applies to `"موظف"`. It does not restrict admins or supervisors if they are listed in `visibleToRoles`.
