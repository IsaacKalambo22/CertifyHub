import type { DuplicateRule, Gender, ParticipantField } from "@/modules/participants";

export const FIELD_LABELS: Record<ParticipantField, string> = {
  firstName: "First name",
  middleName: "Middle name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  gender: "Gender",
  dateOfBirth: "Date of birth",
  nationality: "Nationality",
  address: "Address",
};

export const GENDER_LABELS: Record<Gender, string> = { FEMALE: "Female", MALE: "Male", OTHER: "Other" };

export const RULE_LABELS: Record<DuplicateRule, string> = {
  NAME_AND_DATE_OF_BIRTH: "same name and date of birth",
  LAST_NAME_AND_PHONE: "same last name and phone number",
};

export const participantName = (p: { firstName: string; middleName: string | null; lastName: string }) =>
  [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ");
