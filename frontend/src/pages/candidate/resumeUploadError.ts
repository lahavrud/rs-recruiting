import axios from "axios";

/**
 * The message key for a failed CV upload (profile upload or application
 * edit), or null when the failure isn't about the file. The server decides
 * the type by extension and content: 422/400 is a file it won't take, 413 one
 * over 10MB, 429 the per-account limit (10 uploads an hour).
 */
export function resumeUploadErrorKey(err: unknown): string | null {
  if (!axios.isAxiosError(err)) return null;
  switch (err.response?.status) {
    case 400:
    case 422:
      return "candidate:profile.resume.errors.invalidFile";
    case 413:
      return "candidate:profile.resume.errors.tooLarge";
    case 429:
      return "candidate:profile.resume.errors.tooMany";
    default:
      return null;
  }
}
