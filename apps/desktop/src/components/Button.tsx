import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "secondary" | "quiet" };

export function Button({ tone = "secondary", className, ...rest }: Props) {
  return <button type="button" className={`btn btn-${tone}${className ? ` ${className}` : ""}`} {...rest} />;
}
