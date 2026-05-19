# SirteFlow System Architecture & Guidelines

## Permanent UI & Logic Standards

To ensure consistency and prevent future regressions, all AI interactions must adhere to these absolute rules:

1. **DEATH TO NATIVE DIALOGS:** \
   **Never** use `window.alert`, `window.confirm`, or `window.prompt`. All interactions must use custom React/Tailwind Modals that match the modern SirteFlow aesthetic.

2. **THE RECOVERY RULE:** \
   In case of a "Request Timeout" or failure on a large code modification, do not attempt the same massive refactor. Instead, break the task into smaller, logical sub-tasks.

3. **RBAC ENFORCEMENT:** \
   Always check `currentUser.role` (or equivalent `user?.role`) before rendering sensitive Admin/Coordinator tabs. Normal employees (where role is `'موظف'`) must **never** have access to administrative views like `AppraisalsTab` or `AdminDataTools` unless specifically permitted (e.g., via `isPublicForEmployees` flag for specific templates).

4. **ARABIC RTL FIRST:** \
   All new UI elements, messages, and content must support Arabic layout natively (RTL) and use the established matching fonts and styling.

6. **DYNAMIC MODULE ROUTING:** \
   Hardcoded role checks (like `.includes('مراقب')`) for top-level navigation must never be re-introduced. All top-level module routing must flow dynamically through the `modules_rbac` collection.

### 🛡️ Core Architectural Directives (NEVER VIOLATE)

**RULE 1: ABSOLUTE FIREBASE PATH COERCION**
- *Context:* Firebase `doc()` fails internally with `indexOf is not a function` if passed a Number.
- *Mandate:* NEVER pass a naked dynamic variable as a document ID. ALWAYS wrap it: `doc(db, "collection", String(dynamicId))`.

**RULE 2: NO NAKED `.includes()` OR `.indexOf()`**
- *Context:* Raw form payloads and drafted data often contain Booleans (`true/false`) or Numbers. Calling `.includes()` on them causes hard crashes.
- *Mandate:* NEVER use `.includes()` without a strict type guard. Always use: `if (typeof val === 'string' && val.includes('...'))` or the project's custom `safeIncludes()` helper.

**RULE 3: MUTUALLY EXCLUSIVE WORKFLOW ROUTING**
- *Context:* Approver inboxes must be strictly isolated to prevent Managers from seeing Controller-level pending requests.
- *Mandate:* When writing workflow queries, ensure strict exclusivity. Use explicit fields like `targetRole: 'مراقب'`. The inbox fetch logic MUST strictly filter by this exact stage/role, not just the department.

**RULE 4: DYNAMIC RBAC ONLY**
- *Context:* Hardcoded roles break the system's scalability.
- *Mandate:* Never hardcode module or form visibility (e.g., `if (role === 'موظف')`). Always check against Firestore metadata (e.g., `isGlobalAdmin`, `template.allowedRoles`, or `system_settings/modules_rbac`). For visibility logic and specific role mappings (Smart Alias Mapping for "مراقب قسم" -> "مراقب", etc.), you MUST consult and use the rules defined in `/docs/RBAC_PERMISSIONS_RULES.md`.

**RULE 5: FRONTEND EXCEL PRE-VALIDATION**
- *Context:* Backend rules should remain simple to allow complex queries. The frontend must act as the strict gatekeeper.
- *Mandate:* Any bulk upload (Excel/CSV) MUST be validated row-by-row on the frontend to ensure all records match the uploading admin's explicit `EmpSection` BEFORE initiating any Firebase writes.

**RULE 6: UI BADGE & INBOX PARITY (NO GHOST NOTIFICATIONS)**
- *Context:* Updating the inbox query without updating the global badge counter results in 'Ghost Notifications' (showing 1 pending request, but an empty inbox).
- *Mandate:* Whenever inbox filtering logic changes, the EXACT SAME mutually exclusive role filtering logic MUST be strictly mirrored in the global badge counter fetching logic (e.g., in `Dashboard.tsx` or layout providers) to guarantee absolute mathematical parity.

**RULE 7: EXCEL & PDF EXPORT GUIDELINES**
- *Context:* ExcelJS does not auto-calculate formulas, and template structures are rigid.
- *Mandate:* You MUST consult and follow `/docs/EXCEL_GENERATION_RULES.md` for ANY changes to Excel generation, PDF conversion, or formula calculation. Never guess total cell locations.

**RULE 8: TRANSLATION MANAGER & DYNAMIC PROFILE FIELDS**
- *Context:* The system requires the ability to flexibly hide or rename database fields purely via the Translation Dictionary, affecting how Employee Profiles and Dynamic Maps are rendered.
- *Mandate:* You MUST consult and follow `/docs/TRANSLATION_MANAGER_RULES.md` for ANY changes to the dictionary, Employee Profile modals, or Admin Data Tools. Deleted or empty labels in the dictionary strictly cause those fields to be hidden across the system.

**RULE 9: ASYNC SEARCH & USER DELEGATION**
- *Context:* Because not all employees are loaded into memory initially, components that allow selecting an employee (like role delegation or form entry) must support asynchronous searching.
- *Mandate:* You MUST consult `/docs/USER_DELEGATION_RULES.md` when updating `UserProfileModal.tsx`, Async VLOOKUP in forms, or any component needing to fetch employees that aren't loaded in the local state. Always cache asynchronously selected items to maintain UI state after the search term is cleared.

**RULE 10: NOTIFICATIONS & BROADCASTS TIERED VISIBILITY**
- *Context:* The Smart Announcement System allows managers and administrators to broadcast messages to either completely public audiences ('الجميع') or specific departments.
- *Mandate:* NEVER assume an announcement made to a specific audience restricts its *Visibility to its Creator or Global Admins*. The filtering logic (`activeAnnouncements`) MUST always include `a.createdBy === user?.empName` and explicit `isSysAdmin || isManager` checks to bypass target audience restrictions, ensuring creators can always view, edit, or delete their own targeted broadcasts.

**RULE 11: ACCOUNT PASSWORD RESETS & FIREBASE ADMIN AUTH**
- *Context:* Admin password resets require server-side elevation via `firebase-admin/auth`. Using frontend client SDKs fails due to permissions.
- *Mandate:* ALWAYS use `getAuth()` from `import { getAuth } from "firebase-admin/auth"` inside `server.ts` to execute `getUserByEmail()`, `updateUser()`, or `createUser()`. NEVER use `admin.auth()` because it throws `TypeError: admin.auth is not a function` in the latest modular Firebase Admin SDK versions.

**RULE 12: PDF & FILE PREVIEW ARCHITECTURE**
- *Context:* File previews, especially PDF generation/rendering and blob handling, are heavily restricted by browser CORS, memory ceilings, and frame isolation.
- *Mandate:* You MUST route file preview rendering, downloading, and PDF conversion exclusively through the backend API endpoints in `server.ts` (e.g., `/api/graph/proxy-pdf`, `/api/render-page`). NEVER attempt to render complex Word/PDF documents entirely client-side using pure JavaScript libraries without robust backend proxying.