import { useEffect, useState } from 'react';
import { loadPracticeRole, savePracticeRole } from './parityStore';
import { can, ROLE_LABEL, STAFF_ROLES, type StaffAction, type StaffRole } from './rbac';

export function useStaffRole() {
  const [role, setRoleState] = useState<StaffRole>('shop_manager');
  useEffect(() => {
    setRoleState(loadPracticeRole());
  }, []);
  const setRole = (next: StaffRole) => {
    savePracticeRole(next);
    setRoleState(next);
  };
  return {
    role,
    label: ROLE_LABEL[role],
    setRole,
    allowed: (action: StaffAction) => can(role, action),
    roles: STAFF_ROLES,
  };
}
