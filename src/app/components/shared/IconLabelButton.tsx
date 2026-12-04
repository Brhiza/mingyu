import type { LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from '../../../components/ui/button';

interface IconLabelButtonProps extends ButtonProps {
  icon: LucideIcon;
  iconClassName?: string;
  decorative?: boolean;
}

export function IconLabelButton({ icon: Icon, iconClassName = 'h-3.5 w-3.5', decorative, children, ...props }: IconLabelButtonProps) {
  return <Button {...props}>
    <Icon className={iconClassName} aria-hidden={decorative || undefined} />
    <span>{children}</span>
  </Button>;
}
