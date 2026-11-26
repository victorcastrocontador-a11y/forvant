# Schemas XSD do leiaute nacional da NFS-e (v1.01)

Cópia dos schemas publicados pela Receita Federal / CGNFS-e (Sistema Nacional NFS-e),
usados apenas nos testes automatizados para validar o XML gerado.

Ajuste local: em `tiposSimples_v1.01.xsd` (tipo `TSSerieDPS`) o padrão original
`^0{0,4}\d{1,5}$` foi trocado por `0{0,4}\d{1,5}`. Em expressões regulares de XSD,
`^` e `$` não são âncoras, e sim caracteres literais; validadores estritos (libxml2)
rejeitariam qualquer série válida. O validador da Sefin trata o padrão como âncoras.

Ao publicar nova versão do leiaute, substitua os arquivos e repita esse ajuste se necessário.
