export interface AppraisalCriterion {
  id: string;
  name: string;
  maxScore: number;
}

export interface AppraisalConfig {
  supervisoryCriteria: AppraisalCriterion[];
  nonSupervisoryCriteria: AppraisalCriterion[];
  supervisoryTemplateId?: string;
  nonSupervisoryTemplateId?: string;
  allowAppraisalArchivalDelete?: boolean;
}
