import { PERMISSIONS } from '../../constants/permissions.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';

export function assertCanReadUniversityRecord(auth, student) {
  if (
    (student.userId && student.userId === auth.user.id) ||
    auth.permissions.some((permission) =>
      [PERMISSIONS.STUDENT_RECORD_READ_ALL, PERMISSIONS.STUDENT_RECORD_MANAGE, PERMISSIONS.SYSTEM_ADMINISTER].includes(
        permission
      )
    )
  ) {
    return;
  }
  throw new AuthorizationError();
}

export function assertCanManageUniversityRecord(auth) {
  if (
    auth.permissions.some((permission) =>
      [PERMISSIONS.STUDENT_RECORD_MANAGE, PERMISSIONS.SYSTEM_ADMINISTER].includes(permission)
    )
  ) {
    return;
  }
  throw new AuthorizationError();
}
