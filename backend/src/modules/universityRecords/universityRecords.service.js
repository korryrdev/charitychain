import { AppError } from '../../errors/AppError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { assertCanManageUniversityRecord, assertCanReadUniversityRecord } from './universityRecords.policy.js';
import { toUniversityRecord } from './universityRecords.mapper.js';
import { universityRecordsRepository } from './universityRecords.repository.js';

function missing(message = 'Student university record not found.') {
  return new AppError({ message, code: ERROR_CODES.STUDENT_NOT_FOUND, statusCode: 404 });
}

export function createUniversityRecordsService(repository = universityRecordsRepository) {
  return {
    async mine(auth) {
      const student = await repository.findStudentByUserId(auth.user.id);
      if (!student) throw missing();
      const activeSemester = await repository.findSemester();
      return toUniversityRecord(student, activeSemester);
    },
    async get(auth, studentId) {
      const student = await repository.findStudentById(studentId);
      if (!student) throw missing();
      assertCanReadUniversityRecord(auth, student);
      const activeSemester = await repository.findSemester();
      return toUniversityRecord(student, activeSemester);
    },
    async exams(auth, studentId, semesterCode) {
      const student = await repository.findStudentById(studentId);
      if (!student) throw missing();
      assertCanReadUniversityRecord(auth, student);
      const semester = await repository.findSemester(semesterCode);
      if (!semester) throw missing('Academic semester not found.');
      return repository.examCalendars(semester.id, student.programme);
    },
    async updateInstitutionalRecord(auth, studentId, input) {
      assertCanManageUniversityRecord(auth);
      const existing = await repository.findStudentById(studentId);
      if (!existing) throw missing();
      const targetSemesterCode = input.financialRecord?.semesterCode ?? input.payment?.semesterCode;
      const semester = await repository.findSemester(targetSemesterCode);
      if ((input.financialRecord || input.payment) && !semester) {
        throw missing('Active academic semester not found.');
      }
      const updated = await repository.updateInstitutionalRecord(studentId, semester?.id ?? null, input);
      const activeSemester = await repository.findSemester();
      return toUniversityRecord(updated, activeSemester);
    },
  };
}

export const universityRecordsService = createUniversityRecordsService();
