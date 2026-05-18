# Translation Manager & Dynamic Profile Fields Rules

## 1. The Single Source of Truth
The `system_settings/translations` document in Firestore is the absolute single source of truth for mapping raw Database Keys (e.g., `EmpName`, `db`, `hire_date`) to Human-Readable Arabic UI Labels (e.g., `الاسم الرباعي`, `تاريخ الميلاد`, `تاريخ التعيين`).

## 2. The Strict Filtering Mandate (Hiding Fields)
A database field is **ONLY** allowed to be rendered in dynamic user-facing components (like the Employee Profile Modal) if it possesses a valid, non-empty translation label.

If an admin wishes to hide a database field from the UI, they must **Delete** its label from the Translation Manager.

**Implementation Rule:**
Whenever looping over employee data to render properties dynamically, you MUST employ the following bulletproof filter:

```typescript
Object.entries(employeeData)
  .filter(([key]) => {
    const label = translations?.[key];
    // BULLETPROOF FILTER: Must exist, be a string, and not be empty/spaces
    return label && typeof label === 'string' && label.trim() !== '';
  })
```
*Never map over `employeeData` blindly without consulting the `translations` object.*

## 3. Translation Manager Operations
The `TranslationManagerModal` acts as the interface for admins to manage these keys.

- **Showing New/Untranslated Keys:** The translation manager must actively identify database fields that exist in the system but do not yet have a translation. It must render these keys to allow the admin to assign them a label.
- **Auto-Injection of New Keys:** If new fields are added to the Excel DB import, they must automatically surface as "Untranslated" in the manager.
- **Deletion:** The manager provides a UI to delete translations. Deleting a translation removes the key entirely from the Firestore dictionary, forcing the strict filter (Rule 2) to hide the field everywhere in the app.

## 4. Date Auto-Formatting
When dynamically mapping fields (especially in the Profile Modal or Admin Data Tools), dates from Excel are often stored as integers stringified (e.g. `"34616"`). You MUST use the `formatIfExcelDate(value, key)` helper function.

**CRITICAL Constraint:** The `formatIfExcelDate` function MUST accept the db identifier `key` as its second argument to ensure it only transforms values that are *known* date fields, preventing false positives like converting Employee IDs into dates.

```typescript
// Correct mapping logic
.map(([key, value]) => {
    const displayLabel = translations[key];
    const displayValue = formatIfExcelDate(value, key); // ALWAYS PASS THE KEY

    return (
      <div key={key}>
        <label>{displayLabel}</label>
        <span>{displayValue}</span>
      </div>
    );
})
```

Failure to pass the `key` will result in systemic data corruption where random numbers are accidentally displayed as dates.
