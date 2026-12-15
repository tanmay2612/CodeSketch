import type { ComponentProps } from "react";

type ButtonProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" };

export function Button({ variant = "primary", className = "", type = "button", ...props }: ButtonProps) {
  const colors = variant === "secondary"
    ? "bg-gray-200 text-gray-900 hover:bg-gray-300"
    : "bg-blue-600 text-white hover:bg-blue-700";
  return (
    <button {...props} type={type}
      className={`flex items-center justify-center rounded-md px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${colors} ${className}`}
    />
  );
}
