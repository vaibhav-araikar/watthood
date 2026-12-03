import { useId } from "react";

const Input = ({
  label,
  error,
  id,
  type = "text",
  className = "",
  ...props
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;

  return (
    <div className="flex flex-col gap-2">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium">
          {label}
        </label>
      )}

      <input
        id={inputId}
        type={type}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`
                    w-full min-h-11 px-4 py-3
                    bg-input border rounded-control
                    text-sm text-text-primary
                    placeholder:text-text-secondary
                    outline-none focus:border-primary
                    ${error ? "border-red-400" : "border-border"}
                    ${className}
                `}
        {...props}
      />

      {error && (
        <p id={`${inputId}-error`} className="text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
};

export default Input;
