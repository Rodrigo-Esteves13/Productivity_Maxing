interface FormErrorProps {
  message: string;
}

export default function FormError({ message }: FormErrorProps) {
  return (
    // role="alert" makes this an assertive live region: a screen reader
    // announces the message the moment it appears, even if focus stays on
    // the form field. Without this, a login error is only perceivable
    // visually.
    <div
      role="alert"
      className="p-3 bg-red-900/50 border border-red-500 rounded-lg text-red-200 text-sm"
    >
      {message}
    </div>
  );
}
