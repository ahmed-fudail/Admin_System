export const isTemplateVisible = (template: any, currentUserRole: string) => {
    if (!currentUserRole || !template) return false;
    
    // 1. Normalize for comparison
    const userRole = String(currentUserRole).trim();

    // 2. Master Kill-Switch
    if (template.masterVisibility === false) return false;

    // 3. Admin Check (Global Access)
    const isAdmin = userRole.toLowerCase().includes('admin');
    if (isAdmin) return true;

    // 4. Regular Employee Check (Strictly for "موظف")
    // This handles the 'allowSelfService' toggle logic
    if (userRole === 'موظف') {
        return template.allowSelfService === true;
    }

    // 5. Advanced Role Check with SMART ALIAS MAPPING
    if (template.visibleToRoles && Array.isArray(template.visibleToRoles)) {
        return template.visibleToRoles.some((allowedRole: string) => {
            const normalizedAllowed = String(allowedRole).trim();
            
            // UI says "مراقب قسم", DB says "مراقب الميثانول" -> Check for base word "مراقب"
            if (normalizedAllowed === 'مراقب قسم' && userRole.includes('مراقب')) return true;
            
            // UI says "مدير تصنيع", DB says "مدير" -> Check for base word "مدير"
            if (normalizedAllowed === 'مدير تصنيع' && userRole.includes('مدير')) return true;
            
            // Fallback for "موظف وحدة إدارية" and others
            return userRole.includes(normalizedAllowed);
        });
    }

    return false;
};

