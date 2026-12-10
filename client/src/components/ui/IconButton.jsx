import React from 'react';

const VARIANTS = {
  ghost: 'text-gray-500 hover:text-navy hover:bg-gray-100 dark:text-gray-400 dark:hover:text-white dark:hover:bg-white/10',
  subtle: 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/5 dark:text-gray-200 dark:hover:bg-white/10',
  danger: 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/30',
};

export function IconButton({
  icon: Icon,
  label,
  onClick,
  variant = 'ghost',
  disabled = false,
  className = '',
  children,
  ...rest
}) {
  const variantCls = VARIANTS[variant] || VARIANTS.ghost;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center w-9 h-9 rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${variantCls} ${className}`}
      {...rest}
    >
      {Icon ? <Icon className="w-4 h-4" aria-hidden="true" /> : children}
    </button>
  );
}

export default IconButton;
