# SirteFlow User Delegation & Async Search Rules

> **⚠️ CRITICAL WARNING FOR AI AGENTS AND DEVELOPERS:** 
> Do NOT modify the user delegation logic or async searches without consulting this file. The system depends on fetching employees who may not be in the initial limited load.

## 1. Async Search for Delegation (The Cache & Search Rule)
* **Architecture:** The `UserProfileModal.tsx` handles temporary role delegation. Since the frontend may only download a limited subset of `employees` on initial load, targeting an employee outside that initial batch requires an asynchronous search to Firestore.
* **Rule:** You MUST implement an async search against the `employees` collection (by `EmpID` as document ID / field, or by `EmpName` using prefix querying) and merge these `asyncSearchResults` with the existing `selectableEmployees`.
* **State Management:** When a user clicks on an asynchronously loaded employee to delegate to, you MUST cache this selected employee in a `cachedSelectedEmployees` state array. If you do not do this, clearing the search box will cause the selected `delegatedToEmpId` to reference an undefined local object, resulting in a display of "موظف غير معروف" (Unknown Employee).

## 2. Delegation State Saving & Optimistic Updates
* **Rule:** When the user clicks "Save" to grant a delegation, you must immediately update the local reactive state `activeDelegationTarget` upon successful Firestore write, along with writing to the target employee's `system_roles` document.
* **Implementation:**
```javascript
const newDelegation = {
  grantedByUid: String(user.empId),
  grantedByName: String(user.empName),
  grantedRole: String(grantedRole),
  expiresAt: String(delegationExpiry)
};

await setDoc(doc(db, 'system_roles', String(targetEmp.EmpID)), {
  delegation: newDelegation
}, { merge: true });

setActiveDelegationTarget({
  id: String(targetEmp.EmpID),
  EmpName: targetEmp.EmpName || 'موظف غير معروف',
  delegation: newDelegation
});
```
* **Data Normalization:** Always fallback `EmpName` to `name`, and enforce string data types when pulling from raw document `data()` during async fetches to prevent `undefined` properties.

## 3. Dynamic Form VLOOKUP (AdminDataTools)
*(Reference also Section 6 in DATA_PROCESSING_RULES.md)*
* When implementing `onChange` for inputs like `EmpID` that act as foreign keys, the change handler must be `async` and trigger a database fetch if the ID is not found locally.
* You **MUST** use immutable state updater patterns (like passed callback to `setDynamicFieldValues`) that double-check against race conditions (e.g., verifying if the input value hasn't changed while awaiting the fetch result).
