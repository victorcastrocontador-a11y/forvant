import { Link } from 'react-router-dom';
import { MapPinOff } from 'lucide-react';
import { Button, EmptyState } from '../components/ui';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <EmptyState icon={MapPinOff} title="Página não encontrada" description="O endereço acessado não existe nesta demo." action={<Link to="/"><Button>Voltar ao início</Button></Link>} />
    </div>
  );
}
