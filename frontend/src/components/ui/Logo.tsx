import { useState } from "react";

interface LogoProps {
  className?: string;
  size?: number;
  /**
   * Next to the visible name "RS Recruiting" (a header link), the image adds
   * nothing: `alt=""`, or the link reads "RS Recruiting RS Recruiting". Alone,
   * the image is the name, as in the footer's logo link.
   */
  isDecorative?: boolean;
}

export default function Logo({ className = "", size = 36, isDecorative = false }: LogoProps) {
  const [isLoaded, setIsLoaded] = useState(false);

  return (
    <img
      src="/logo.svg"
      alt={isDecorative ? "" : "RS Recruiting"}
      width={size}
      height={size}
      onLoad={() => setIsLoaded(true)}
      onError={() => setIsLoaded(true)}
      style={{ width: size, height: size, opacity: isLoaded ? 1 : 0, transition: "opacity 0.25s ease" }}
      className={`inline-block shrink-0 ${className}`}
    />
  );
}
