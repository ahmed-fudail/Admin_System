import { query, collection, where, or, and, Query } from 'firebase/firestore';

export function getInboxQuery(db: any, user: any, isGlobalAdmin: boolean): Query | null {
  if (!user?.empId && !isGlobalAdmin) return null;
  
  const roleStr = typeof user?.role === 'string' ? user.role : String(user?.role || '');
  const isSuperAdmin = roleStr.indexOf('Super Admin') !== -1 || user?.email === 'blurship@gmail.com' || user?.empId === '8842';
  
  if (isGlobalAdmin && isSuperAdmin) {
    return query(collection(db, 'form_requests')); // returns all for super admin
  }
  
  let effectiveRoles = [roleStr];
  const today = new Date().toISOString().split('T')[0];
  if (user?.delegation && user.delegation.expiresAt >= today && user.delegation.grantedRole) {
    effectiveRoles.push(user.delegation.grantedRole);
  }

  const baseTargetRoles: string[] = [];
  effectiveRoles.forEach(r => {
    if (r.indexOf("مدير") !== -1 && r.indexOf("مراقب") === -1) {
      baseTargetRoles.push("مدير");
    } else if (r.indexOf("مراقب") !== -1) {
      baseTargetRoles.push("مراقب");
    } else if (r.indexOf("وحدة إدارية") !== -1) {
      baseTargetRoles.push("موظف وحدة إدارية");
    } else {
      if (r) baseTargetRoles.push(r);
    }
  });

  const uniqueTargetRoles = Array.from(new Set(baseTargetRoles));
  
  if (uniqueTargetRoles.length === 0) {
    uniqueTargetRoles.push(roleStr || "");
  }

  // To support multiple target roles in Firestore without 'in' limit issues or complex 'or' query, 
  // we use an "in" query for 'targetRole'.
  return query(
    collection(db, 'form_requests'), 
    or(
      where('targetUid', '==', user?.empId || ''),
      where('managerId', '==', user?.empId || ''),
      where('forwardedTo', '==', user?.empId || ''),
      and(
        where('targetRole', 'in', uniqueTargetRoles),
        where('targetDepartment', 'in', [user?.section || '', 'ALL'])
      )
    )
  );
}

export function getPendingInboxQuery(db: any, user: any, isGlobalAdmin: boolean): Query | null {
  if (!user?.empId && !isGlobalAdmin) return null;
  
  const roleStr = typeof user?.role === 'string' ? user.role : String(user?.role || '');
  const isSuperAdmin = roleStr.indexOf('Super Admin') !== -1 || user?.email === 'blurship@gmail.com' || user?.empId === '8842';
  
  if (isGlobalAdmin && isSuperAdmin) {
    return query(collection(db, 'form_requests'), where('status', '==', 'pending'));
  }
  
  let effectiveRoles = [roleStr];
  const today = new Date().toISOString().split('T')[0];
  if (user?.delegation && user.delegation.expiresAt >= today && user.delegation.grantedRole) {
    effectiveRoles.push(user.delegation.grantedRole);
  }

  const baseTargetRoles: string[] = [];
  effectiveRoles.forEach(r => {
    if (r.indexOf("مدير") !== -1 && r.indexOf("مراقب") === -1) {
      baseTargetRoles.push("مدير");
    } else if (r.indexOf("مراقب") !== -1) {
      baseTargetRoles.push("مراقب");
    } else if (r.indexOf("وحدة إدارية") !== -1) {
      baseTargetRoles.push("موظف وحدة إدارية");
    } else {
      if (r) baseTargetRoles.push(r);
    }
  });

  const uniqueTargetRoles = Array.from(new Set(baseTargetRoles));
  
  if (uniqueTargetRoles.length === 0) {
    uniqueTargetRoles.push(roleStr || "");
  }

  return query(
    collection(db, 'form_requests'), 
    and(
      where('status', '==', 'pending'),
      or(
        where('targetUid', '==', user?.empId || ''),
        where('managerId', '==', user?.empId || ''),
        where('forwardedTo', '==', user?.empId || ''),
        and(
          where('targetRole', 'in', uniqueTargetRoles),
          where('targetDepartment', 'in', [user?.section || '', 'ALL'])
        )
      )
    )
  );
}
