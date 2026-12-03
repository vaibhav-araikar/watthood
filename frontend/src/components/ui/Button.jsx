const variants = {
  primary: "bg-primary text-text-on-primary hover:bg-primary-hover",

  secondary: "bg-elevated text-text-primary hover:bg-input",

  outline: "border border-border text-text-primary hover:bg-elevated",

  ghost: "text-text-secondary hover:bg-elevated hover:text-text-primary",
};

const Button = ({
  children,
  variant = "primary",
  type = "button",
  className = "",
  disabled = false,
  ...props
}) => {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`
                inline-flex items-center justify-center gap-2
                min-h-11 px-5 py-3
                rounded-control font-semibold text-sm
                transition-colors duration-200
                disabled:opacity-50
                ${variants[variant] || variants.primary}
                ${className}
            `}
      {...props}
    >
      {children}
    </button>
  );
};

export default Button;
