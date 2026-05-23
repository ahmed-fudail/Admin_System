
export type UserRole = string;

export interface Employee {
  EmpID: string;
  EmpName: string;
  EmpSection: string;
  EmpDept?: string;
  EmpJob?: string;
  Email?: string;
  [key: string]: any; // Allow dynamic fields from Excel columns
}

export interface SystemRole {
  role: string;
  department?: string;
  section?: string;
  empName?: string;
  needsPasswordChange?: boolean;
  isTempPassword?: boolean;
  signatureBase64?: string;
  phoneNumber?: string;
  officialEmail?: string;
  delegation?: {
    grantedByUid: string;
    grantedByName: string;
    grantedRole: string;
    expiresAt: string;
  };
}

export interface UserSession {
  uid: string;
  empId: string;
  empName?: string;
  email: string;
  role: string;
  department?: string;
  section?: string;
  employeeData?: Employee;
  needsPasswordChange?: boolean;
  isTempPassword?: boolean;
  signatureBase64?: string;
  phoneNumber?: string;
  officialEmail?: string;
  fcmToken?: string;
  fcmTokenUpdatedAt?: string;
  isQuotaFallback?: boolean;
  delegation?: {
    grantedByUid: string;
    grantedByName: string;
    grantedRole: string;
    expiresAt: string;
  };
}

export interface ArchiveEntry {
  id?: string;
  actionType: 'رفع بيانات' | 'إصدار نموذج' | 'حذف مستخدم' | 'تحديث كلمة مرور';
  uploaderName: string;
  uploaderId: string;
  fileName?: string;
  formName?: string;
  recipientName?: string;
  recipientId?: string;
  department: string;
  timestamp: any; // Firestore serverTimestamp
}
