/**
 * Lista curada de habilidades e cargos padronizados.
 * Cada grupo: [nome padrão exibido, ...variações aceitas como equivalentes].
 * Para ampliar a cobertura, basta incluir novos grupos aqui.
 */
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // Tecnologia
  ['React', 'ReactJS', 'React.js', 'React JS'],
  ['Node.js', 'NodeJS', 'Node JS', 'Node'],
  ['JavaScript', 'JS', 'Java Script', 'ECMAScript'],
  ['TypeScript', 'TS', 'Type Script'],
  ['Vue.js', 'Vue', 'VueJS', 'Vue JS'],
  ['Angular', 'AngularJS', 'Angular JS'],
  ['Next.js', 'NextJS', 'Next JS'],
  ['C#', 'C Sharp', 'CSharp'],
  ['.NET', 'dotnet', 'Dot Net', 'ASP.NET'],
  ['C++', 'CPP', 'C Plus Plus'],
  ['PostgreSQL', 'Postgres', 'Postgre SQL'],
  ['MySQL', 'My SQL'],
  ['MongoDB', 'Mongo', 'Mongo DB'],
  ['SQL Server', 'MSSQL', 'MS SQL', 'Microsoft SQL Server'],
  ['Amazon Web Services', 'AWS', 'Amazon AWS'],
  ['Google Cloud', 'GCP', 'Google Cloud Platform'],
  ['Kubernetes', 'K8s'],
  ['Design Systems', 'Design System'],
  ['Power BI', 'PowerBI', 'Microsoft Power BI'],
  ['Pacote Office', 'Microsoft Office', 'MS Office', 'Office'],
  ['Excel', 'Microsoft Excel', 'MS Excel'],
  ['Desenvolvedor', 'Programador', 'Developer', 'Dev'],
  ['Analista de Sistemas', 'Analista de TI', 'Analista de Tecnologia'],
  ['QA', 'Quality Assurance', 'Analista de Qualidade de Software', 'Testador'],
  ['UX Design', 'UX', 'User Experience', 'Experiência do Usuário'],
  // Logística e operação
  [
    'Operador de Empilhadeira',
    'Empilhadeira',
    'Empilhadeirista',
    'Operador de Empilhadeiras',
  ],
  ['Auxiliar de Logística', 'Auxiliar Logístico', 'Ajudante de Logística'],
  ['Auxiliar de Almoxarifado', 'Almoxarife', 'Almoxarifado'],
  ['Conferente', 'Conferente de Carga', 'Conferente de Estoque'],
  ['Motorista', 'Condutor', 'Motorista Entregador'],
  ['Operador de Produção', 'Operador de Máquinas', 'Operador Produtivo'],
  ['Controle de Estoque', 'Gestão de Estoque', 'Inventário'],
  ['Separador de Pedidos', 'Separação de Pedidos', 'Picking', 'Separador'],
  ['Soldador', 'Soldagem'],
  ['Eletricista', 'Eletricista Industrial', 'Eletricista de Manutenção'],
  ['Mecânico de Manutenção', 'Manutenção Mecânica', 'Mecânico Industrial'],
  // Administrativo, vendas e atendimento
  [
    'Auxiliar Administrativo',
    'Assistente Administrativo',
    'Aux. Administrativo',
    'Auxiliar de Escritório',
  ],
  [
    'Atendimento ao Cliente',
    'Atendente',
    'SAC',
    'Customer Service',
    'Customer Success',
  ],
  [
    'Vendedor',
    'Consultor de Vendas',
    'Representante de Vendas',
    'Executivo de Vendas',
  ],
  ['Recursos Humanos', 'RH'],
  ['Departamento Pessoal', 'DP', 'Folha de Pagamento'],
  ['Contabilidade', 'Contábil', 'Analista Contábil'],
  ['Recepcionista', 'Recepção', 'Atendente de Recepção'],
  // Idiomas
  ['Inglês', 'English', 'Ingles'],
  ['Espanhol', 'Spanish', 'Español'],
];
