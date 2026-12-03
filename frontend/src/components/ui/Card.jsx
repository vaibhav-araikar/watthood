const Card = ({ children, className = "", ...props }) => {
  return (
    <div
      className={`
                bg-card border border-border
                rounded-card p-5
                ${className}
            `}
      {...props}
    >
      {children}
    </div>
  );
};

export default Card;
