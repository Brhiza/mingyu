import { Button, type ButtonProps } from '../../../components/ui/button';

export function StudioButton(props: Omit<ButtonProps, 'variant' | 'size'>) {
  return <Button variant={null} size={null} {...props} />;
}
