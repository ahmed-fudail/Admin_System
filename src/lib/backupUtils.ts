import { collection, getDocs, writeBatch, doc } from 'firebase/firestore';
import { db } from './firebase';

export const exportSystemDataToJson = async () => {
  // Collections that define system configurations, templates, paths
  const collectionsToExport = [
    'document_templates',
    'modules_rbac',
    'system_settings',
    'system_roles',
    'translations',
    // 'form_requests', // Excluded by default to only backup config, but can be added back if needed
  ];

  const backupData: Record<string, any[]> = {};

  for (const collectionName of collectionsToExport) {
    try {
      const querySnapshot = await getDocs(collection(db, collectionName));
      const docs: any[] = [];
      querySnapshot.forEach((doc) => {
        // Must extract each doc with its original ID
        docs.push({ id: doc.id, ...doc.data() });
      });
      backupData[collectionName] = docs;
    } catch (error) {
      console.warn(`Failed to export collection: ${collectionName}`, error);
      // Optional: stop or continue. Continuing preserves partial backups.
    }
  }

  return backupData;
};

export const downloadBackupAsFile = (backupData: any) => {
  const dataStr = JSON.stringify(backupData, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  
  const fileName = `admin_system_backup_${year}_${month}_${day}.json`;

  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  
  // Cleanup
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const importSystemDataFromJson = async (jsonData: Record<string, any[]>) => {
  let batch = writeBatch(db);
  let operationCount = 0;

  for (const collectionName of Object.keys(jsonData)) {
    const documents = jsonData[collectionName];
    if (!Array.isArray(documents)) continue;

    for (const docData of documents) {
      if (!docData || !docData.id) continue;
      
      const docRef = doc(db, collectionName, docData.id);
      
      // Remove the id from the data to be saved to avoid duplication
      const dataToSave = { ...docData };
      delete dataToSave.id;

      batch.set(docRef, dataToSave);
      operationCount++;

      if (operationCount >= 450) {
        await batch.commit();
        batch = writeBatch(db);
        operationCount = 0;
      }
    }
  }

  if (operationCount > 0) {
    await batch.commit();
  }
};
