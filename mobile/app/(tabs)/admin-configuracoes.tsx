import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  Switch,
  ActivityIndicator,
  TextInput,
  Pressable,
  Platform,
} from 'react-native';


import { SafeIcon } from '../../components/SafeIcon';
import api from '../../src/services/api';
import { employeeService, userService, companyService, idleTimeConfigService, roleService } from '../../src/services/api';
import { useAuth } from '../../src/contexts/AuthContext';
import ScreenIdentifier from '../../src/components/ScreenIdentifier';
import { useNavigation } from '@react-navigation/native';
import { router } from 'expo-router';
import { getInfinitePayEnabled, setInfinitePayEnabled, getInfinitePayHandle, setInfinitePayHandle } from '../../src/services/infinitePayService';
import NfceService from '../../src/services/NfceService';
import LicenseService, { LicenseStatusResponse } from '../../src/services/LicenseService';

interface Employee {
  _id: string;
  nome: string;
  telefone: string;
  ativo: boolean;
}

interface UserPermissions {
  _id: string;
  nome: string;
  email: string;
  tipo: 'admin' | 'funcionario';
  roleId?: number;
  role?: { nome: string };
  funcionario?: Employee;
  permissoes: {
    produtos: boolean;
    funcionarios: boolean;
    clientes: boolean;
    vendas: boolean;
    relatorios: boolean;
    configuracoes: boolean;
  };
  ativo: boolean;
}

export default function AdminConfiguracoesScreen() {
  const { isAdmin, user } = useAuth() as any;
  const [users, setUsers] = useState<UserPermissions[]>([]);
  const [employeesList, setEmployeesList] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserPermissions | null>(null);
  
  // States para Cadastro de Empresa
  const [companyModalVisible, setCompanyModalVisible] = useState(false);
  const [companyData, setCompanyData] = useState<any>({});
  const [companyErrors, setCompanyErrors] = useState<any>({});
  const [loadingCompany, setLoadingCompany] = useState(false);
  
  // Roles
  // Roles & Employees
  const [rolesList, setRolesList] = useState<any[]>([]); 
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  
  // Creation State
  const [isCreating, setIsCreating] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');

  // States para Controle de Cores (Tempo sem consumo)
  const [idleTimeModalVisible, setIdleTimeModalVisible] = useState(false);
  const [idleConfig, setIdleConfig] = useState<any>({
    ativo: false,
    usarHoraInclusao: true,
    estagios: [
      { tempo: "00:15:00", cor: "#FFFF00" },
      { tempo: "00:30:00", cor: "#FFA500" },
      { tempo: "00:45:00", cor: "#FF4500" },
      { tempo: "01:00:00", cor: "#FF0000" },
    ]
  });
  const [loadingIdleConfig, setLoadingIdleConfig] = useState(false);

  // States de Contingência NFC-e
  const [contingenciaStatus, setContingenciaStatus] = useState<{
    modoAtivo: boolean;
    dhCont?: string;
    xJust?: string;
    pendentes: number;
    rejeitadas: number;
    expiradas: number;
  } | null>(null);
  const [loadingContingencia, setLoadingContingencia] = useState(false);
  const [contingenciaModalVisible, setContingenciaModalVisible] = useState(false);
  const [contingenciaJustificativa, setContingenciaJustificativa] = useState('');

  // States de Reforma Tributária (IBS / CBS)
  const [reformaModalVisible, setReformaModalVisible] = useState(false);
  const [loadingReforma, setLoadingReforma] = useState(false);
  const [savingReforma, setSavingReforma] = useState(false);
  const [reformaData, setReformaData] = useState({
    reformaTributariaAtiva: false,
    defaultIbsCst: '410',
    defaultIbsClassTrib: '410031',
    defaultIbsAliquota: '0.00',
    defaultIbsAliquotaMun: '0.00',
    defaultCbsCst: '410',
    defaultCbsClassTrib: '410031',
    defaultCbsAliquota: '0.00',
    defaultIsAliquota: '0.00',
  });

  // States de API-NFe (Servidor Fiscal Central)
  const [apiNfeModalVisible, setApiNfeModalVisible] = useState(false);
  const [apiNfeUrl, setApiNfeUrl] = useState('');
  const [apiNfeKey, setApiNfeKey] = useState('');
  const [apiNfeAutoContingency, setApiNfeAutoContingency] = useState(true);
  const [loadingApiNfe, setLoadingApiNfe] = useState(false);
  const [savingApiNfe, setSavingApiNfe] = useState(false);
  const [testingApiNfe, setTestingApiNfe] = useState(false);
  const [apiNfeTestMsg, setApiNfeTestMsg] = useState<null | { ok: boolean; text: string }>(null);

  // States de Licença KeyGuard
  const [kgModalVisible, setKgModalVisible] = useState(false);
  const [kgUrl, setKgUrl] = useState('');
  const [kgSlug, setKgSlug] = useState('barcash');
  const [kgKey, setKgKey] = useState('');
  const [kgTrialEmail, setKgTrialEmail] = useState('');
  const [kgStatus, setKgStatus] = useState<LicenseStatusResponse | null>(null);
  const [kgLoading, setKgLoading] = useState(false);
  const [kgFeedback, setKgFeedback] = useState<null | { ok: boolean; text: string }>(null);

  // States para Limpeza de Movimentações / Reset da Base
  const [modalResetVisible, setModalResetVisible] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetUsername, setResetUsername] = useState('');
  const [infinitePayEnabled, setInfinitePayEnabledState] = useState(false);
  const [infinitePayHandle, setInfinitePayHandleState] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmWord, setResetConfirmWord] = useState('');
  const [resetOptions, setResetOptions] = useState({
    sales: true,
    caixa: true,
    stockMovements: true,
    zeroProductStock: false,
    nfce: true,
    logs: true,
    customers: false,
  });

  const handleAbrirResetModal = () => {
    setResetUsername(user?.email || user?.nome || '');
    setResetPassword('');
    setResetConfirmWord('');
    setModalResetVisible(true);
  };

  const handleExecuteReset = async () => {
    if (resetConfirmWord.trim().toUpperCase() !== 'ZERAR') {
      if (Platform.OS === 'web') window.alert('Digite a palavra ZERAR para confirmar.');
      else Alert.alert('Atenção', 'Digite a palavra ZERAR para confirmar.');
      return;
    }
    if (!resetUsername.trim() || !resetPassword.trim()) {
      if (Platform.OS === 'web') window.alert('Informe o usuário e a senha do administrador.');
      else Alert.alert('Atenção', 'Informe o usuário e a senha do administrador.');
      return;
    }

    if (Platform.OS === 'web') {
      const ok = window.confirm('Atenção: Um backup completo será salvo e baixado no seu navegador, e as movimentações selecionadas serão apagadas permanentemente.\\n\\nDeseja continuar?');
      if (!ok) return;
    }

    try {
      setResetLoading(true);
      const res = await api.post('/system/reset-movements', {
        username: resetUsername.trim(),
        password: resetPassword,
        confirmWord: resetConfirmWord.trim().toUpperCase(),
        options: resetOptions,
      });

      const data = res.data;
      if (data.downloadUrl && Platform.OS === 'web' && typeof window !== 'undefined') {
        const fullUrl = `${api.defaults.baseURL || ''}${data.downloadUrl}`.replace(/\/api\/api\//, '/api/');
        try {
          const link = document.createElement('a');
          link.href = fullUrl;
          link.setAttribute('download', data.backupFilename);
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        } catch (dlErr) {
          console.warn('Erro ao disparar download automático:', dlErr);
        }
      }

      const msgSucesso = `Limpeza concluída com sucesso!\\n\\nBackup salvo: ${data.backupFilename}\\nOperação executada por: ${data.adminNome}`;
      if (Platform.OS === 'web') window.alert(msgSucesso);
      else Alert.alert('Sucesso', msgSucesso);

      setModalResetVisible(false);
      setResetConfirmWord('');
      setResetPassword('');
    } catch (err: any) {
      console.error('Erro ao executar limpeza:', err);
      const msg = err?.response?.data?.error || err?.message || 'Erro ao processar limpeza da base.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Erro', msg);
    } finally {
      setResetLoading(false);
    }
  };

  const navigation = useNavigation();

  useEffect(() => {
    getInfinitePayEnabled().then(setInfinitePayEnabledState).catch(() => {});
    getInfinitePayHandle().then(setInfinitePayHandleState).catch(() => {});
    if (!isAdmin()) {
      Alert.alert('Acesso Negado', 'Apenas administradores podem acessar as configurações');
      return;
    }
    loadUsers();
  }, []);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const response = await userService.getAll();
      setUsers(Array.isArray(response) ? response : (response?.data ?? []));
      
      // Load Roles
      loadRoles();
      
      // Load Employees
      const emps = await employeeService.getAll();
      setEmployeesList(emps.data || []);
      
    } catch (error: any) {
      console.error('Erro ao carregar usuários:', error);
      Alert.alert('Erro', 'Erro ao carregar usuários');
    } finally {
      setLoading(false);
    }
  };

  const loadRoles = async () => {
      try {
          const res = await roleService.getAll();
          setRolesList(res);
      } catch (e) {
          console.error('Erro roles', e);
      }
  };

  const loadCompany = async () => {
    try {
      setLoadingCompany(true);
      const response = await companyService.get();
      setCompanyData(response.data || {});
      setCompanyModalVisible(true);
    } catch (error) {
      console.error('Erro ao carregar empresa:', error);
      Alert.alert('Erro', 'Não foi possível carregar os dados da empresa');
    } finally {
      setLoadingCompany(false);
    }
  };

  const handleSaveCompany = async () => {
    // Validação de campos obrigatórios
    const requiredFields = ['razaoSocial', 'nomeFantasia', 'cnpj', 'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf', 'ibge'];
    const newErrors: any = {};
    for (const field of requiredFields) {
      if (!companyData[field] || String(companyData[field]).trim() === '') {
        newErrors[field] = true;
      }
    }
    
    if (Object.keys(newErrors).length > 0) {
      setCompanyErrors(newErrors);
      const msg = 'Por favor, preencha todos os campos obrigatórios em vermelho.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Campos Obrigatórios', msg);
      return;
    }
    
    setCompanyErrors({}); // Limpa erros se está tudo ok

    try {
      setLoadingCompany(true);
      await companyService.save(companyData);
      
      const msg = 'Dados da empresa salvos com sucesso!';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Sucesso', msg);

      setCompanyModalVisible(false);
    } catch (error: any) {
      console.error('Erro ao salvar empresa:', error);
      // Extrair mensagem real do erro
      const errorMsg = error.response?.data?.error || error.message || 'Erro desconhecido';
      const msg = `Não foi possível salvar: ${errorMsg}`;
      
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Erro', msg);
    } finally {

      setLoadingCompany(false);
    }
  };

  const loadIdleConfig = async () => {
    try {
      setLoadingIdleConfig(true);
      const response = await idleTimeConfigService.get();
      // Garante que estagios seja array se vier string
      let d = response.data;
      if (d && typeof d.estagios === 'string') {
        try { d.estagios = JSON.parse(d.estagios); } catch {}
      }
      setIdleConfig(d || {
        ativo: false,
        usarHoraInclusao: true,
        estagios: [
          { tempo: "00:15:00", cor: "#FFFF00" },
          { tempo: "00:30:00", cor: "#FFA500" },
          { tempo: "00:45:00", cor: "#FF4500" },
          { tempo: "01:00:00", cor: "#FF0000" },
        ]
      });
      setIdleTimeModalVisible(true);
    } catch (error) {
      console.error('Erro ao carregar config de tempo:', error);
      const msg = 'Não foi possível carregar as configurações de tempo.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Erro', msg);
    } finally {
      setLoadingIdleConfig(false);
    }
  };

  const handleSaveIdleConfig = async () => {
    try {
       setLoadingIdleConfig(true);
       await idleTimeConfigService.save(idleConfig);
       Alert.alert('Sucesso', 'Configuração de tempo salva com sucesso!');
       setIdleTimeModalVisible(false);
    } catch (error) {
       console.error('Erro ao salvar config de tempo:', error);
       Alert.alert('Erro', 'Não foi possível salvar a configuração.');
    } finally {
       setLoadingIdleConfig(false);
    }
  };

  // ── Funções de Contingência ────────────────────────────────────────────────

  const carregarStatusContingencia = async () => {
    try {
      setLoadingContingencia(true);
      const res = await api.get('/nfce/contingencia/lista');
      if (res.data?.ok) {
        setContingenciaStatus({
          modoAtivo: res.data.modoAtivo,
          dhCont: res.data.dhCont,
          xJust: res.data.xJust,
          pendentes: res.data.pendentes || 0,
          rejeitadas: res.data.rejeitadas || 0,
          expiradas: res.data.expiradas || 0,
        });
      }
    } catch (e) {
      Alert.alert('Erro', 'Não foi possível carregar status de contingência.');
    } finally {
      setLoadingContingencia(false);
    }
  };

  const handleAbrirContingencia = () => {
    carregarStatusContingencia();
    setContingenciaModalVisible(true);
  };

  const handleAtivarContingencia = () => {
    if (!contingenciaJustificativa || contingenciaJustificativa.trim().length < 15) {
      Alert.alert('Atenção', 'A justificativa deve ter pelo menos 15 caracteres.');
      return;
    }
    Alert.alert(
      'Ativar Contingência',
      `Confirma ativar o modo de contingência?\n\nJustificativa: "${contingenciaJustificativa}"\n\nAs NFC-es serão emitidas offline até você desativar.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Ativar',
          onPress: async () => {
            try {
              setLoadingContingencia(true);
              await api.post('/nfce/contingencia/ativar', { xJust: contingenciaJustificativa.trim() });
              Alert.alert('✅ Sucesso', 'Modo de contingência ativado!');
              setContingenciaJustificativa('');
              await carregarStatusContingencia();
            } catch (e: any) {
              Alert.alert('Erro', e.response?.data?.message || 'Falha ao ativar contingência.');
            } finally {
              setLoadingContingencia(false);
            }
          }
        }
      ]
    );
  };

  const handleDesativarContingencia = () => {
    Alert.alert(
      'Desativar Contingência',
      `Ao desativar, o sistema tentará retransmitir automaticamente as ${contingenciaStatus?.pendentes || 0} NFC-e(s) pendentes para a SEFAZ.\n\nConfirma?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desativar e Transmitir',
          onPress: async () => {
            try {
              setLoadingContingencia(true);
              await api.post('/nfce/contingencia/desativar');
              Alert.alert('✅ Sucesso', 'Modo desativado. Retransmissão iniciada em background.');
              await carregarStatusContingencia();
            } catch (e: any) {
              Alert.alert('Erro', e.response?.data?.message || 'Falha ao desativar contingência.');
            } finally {
              setLoadingContingencia(false);
            }
          }
        }
      ]
    );
  };

  // ── Funções da Reforma Tributária (IBS / CBS) ─────────────────────────────

  const carregarApiNfeConfig = async () => {
    setLoadingApiNfe(true);
    setApiNfeTestMsg(null);
    try {
      const cfg = await NfceService.getApiNfeConfig();
      if (cfg) {
        setApiNfeUrl(cfg.url || '');
        setApiNfeKey(cfg.apiKey || '');
        setApiNfeAutoContingency(cfg.autoContingency !== false);
      }
    } finally {
      setLoadingApiNfe(false);
    }
  };

  const handleTestarApiNfe = async () => {
    setTestingApiNfe(true);
    setApiNfeTestMsg(null);
    try {
      const res = await NfceService.testApiNfeConnection({
        url: apiNfeUrl.trim(),
        apiKey: apiNfeKey.trim(),
      });
      setApiNfeTestMsg({ ok: true, text: res?.message || 'Conexão OK com a api-nfe!' });
    } catch (e: any) {
      setApiNfeTestMsg({ ok: false, text: typeof e === 'string' ? e : 'Falha ao conectar na api-nfe.' });
    } finally {
      setTestingApiNfe(false);
    }
  };

  const handleSalvarApiNfe = async () => {
    if (!apiNfeUrl.trim()) {
      Alert.alert('API-NFe', 'Informe a URL do servidor api-nfe.');
      return;
    }
    setSavingApiNfe(true);
    setApiNfeTestMsg(null);
    try {
      const res = await NfceService.saveApiNfeConfig({
        url: apiNfeUrl.trim(),
        apiKey: apiNfeKey.trim(),
        autoContingency: apiNfeAutoContingency,
      });
      setApiNfeTestMsg({ ok: true, text: res?.message || 'Configuração salva com sucesso.' });
      Alert.alert('API-NFe', res?.message || 'Configuração salva com sucesso.');
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao salvar configuração da API-NFe.';
      setApiNfeTestMsg({ ok: false, text: msg });
      Alert.alert('API-NFe', msg);
    } finally {
      setSavingApiNfe(false);
    }
  };

  const carregarKeyGuardStatus = async () => {
    setKgLoading(true);
    setKgFeedback(null);
    try {
      const st = await LicenseService.getStatus();
      if (st) {
        setKgStatus(st);
        setKgUrl(st.config?.apiUrl || '');
        setKgSlug(st.config?.productSlug || 'barcash');
        if (st.license?.licenseKey) setKgKey(st.license.licenseKey);
      }
    } finally {
      setKgLoading(false);
    }
  };

  const syncKeyGuardUrlIfNeeded = async () => {
    if (kgUrl.trim()) {
      await LicenseService.saveConfig({
        apiUrl: kgUrl.trim(),
        productSlug: kgSlug.trim() || 'barcash',
      });
    }
  };

  const handleSalvarKeyGuard = async () => {
    setKgLoading(true);
    setKgFeedback(null);
    try {
      const res = await LicenseService.saveConfig({
        apiUrl: kgUrl.trim(),
        productSlug: kgSlug.trim() || 'barcash',
      });
      if (res?.status) setKgStatus(res.status);
      const msg = res?.message || 'Configuração salva.';
      setKgFeedback({ ok: true, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao salvar KeyGuard.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } finally {
      setKgLoading(false);
    }
  };

  const handleAtivarKeyGuard = async () => {
    if (!kgKey.trim()) {
      const msg = 'Informe a chave de licença.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
      return;
    }
    setKgLoading(true);
    setKgFeedback(null);
    try {
      await syncKeyGuardUrlIfNeeded();
      const st = await LicenseService.activate(kgKey.trim());
      setKgStatus(st);
      const ok = Boolean(st?.valid);
      const msg = ok ? 'Licença ativada com sucesso!' : (st?.error || 'Licença inválida.');
      setKgFeedback({ ok, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao ativar licença.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } finally {
      setKgLoading(false);
    }
  };

  const handleTrialKeyGuard = async () => {
    setKgLoading(true);
    setKgFeedback(null);
    try {
      await syncKeyGuardUrlIfNeeded();
      const st = await LicenseService.startTrial(kgTrialEmail.trim() || undefined);
      setKgStatus(st);
      if (st?.license?.licenseKey) setKgKey(st.license.licenseKey);
      const msg = st?.valid ? 'Período de avaliação (Trial) ativado!' : (st?.error || 'Erro ao iniciar trial.');
      setKgFeedback({ ok: Boolean(st?.valid), text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao iniciar trial.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } finally {
      setKgLoading(false);
    }
  };

  const handleValidarKeyGuard = async () => {
    setKgLoading(true);
    setKgFeedback(null);
    try {
      await syncKeyGuardUrlIfNeeded();
      const st = await LicenseService.validateOnline();
      setKgStatus(st);
      const ok = Boolean(st?.valid);
      const msg = ok ? 'Licença validada com sucesso!' : (st?.error || 'Licença inválida.');
      setKgFeedback({ ok, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao validar licença.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } finally {
      setKgLoading(false);
    }
  };

  const handleDesativarKeyGuard = async () => {
    setKgLoading(true);
    setKgFeedback(null);
    try {
      const st = await LicenseService.deactivate();
      setKgStatus(st);
      setKgKey('');
      const msg = 'Licença desativada neste computador.';
      setKgFeedback({ ok: true, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : 'Erro ao desativar.';
      setKgFeedback({ ok: false, text: msg });
      if (Platform.OS !== 'web') Alert.alert('KeyGuard', msg);
    } finally {
      setKgLoading(false);
    }
  };

  const carregarReformaConfig = async () => {
    try {
      setLoadingReforma(true);
      const res = await api.get('/config/fiscal-reforma');
      if (res.data?.ok && res.data?.data) {
        setReformaData({
          reformaTributariaAtiva: !!res.data.data.reformaTributariaAtiva,
          defaultIbsCst: res.data.data.defaultIbsCst ?? '410',
          defaultIbsClassTrib: res.data.data.defaultIbsClassTrib ?? '410031',
          defaultIbsAliquota: String(res.data.data.defaultIbsAliquota ?? '0.00'),
          defaultIbsAliquotaMun: String(res.data.data.defaultIbsAliquotaMun ?? '0.00'),
          defaultCbsCst: res.data.data.defaultCbsCst ?? '410',
          defaultCbsClassTrib: res.data.data.defaultCbsClassTrib ?? '410031',
          defaultCbsAliquota: String(res.data.data.defaultCbsAliquota ?? '0.00'),
          defaultIsAliquota: String(res.data.data.defaultIsAliquota ?? '0.00'),
        });
      }
    } catch (e) {
      console.error('Erro ao carregar configurações da Reforma:', e);
    } finally {
      setLoadingReforma(false);
    }
  };

  const handleSalvarReforma = async () => {
    try {
      setSavingReforma(true);
      await api.post('/config/fiscal-reforma', reformaData);
      const msg = 'Configurações da Reforma Tributária salvas com sucesso!';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Sucesso', msg);
      setReformaModalVisible(false);
    } catch (e: any) {
      const err = e.response?.data?.message || e.message || 'Erro ao salvar';
      if (Platform.OS === 'web') window.alert('Erro: ' + err);
      else Alert.alert('Erro', err);
    } finally {
      setSavingReforma(false);
    }
  };

  const handleAbrirReformaTributaria = () => {
    setReformaModalVisible(true);
    carregarReformaConfig();
  };

  const fetchAddressByCep = async (cep: string) => {
    // Remove caracteres não numéricos
    const cleanCep = cep.replace(/\D/g, '');
    if (cleanCep.length !== 8) {
        Alert.alert('CEP Inválido', 'O CEP deve conter 8 dígitos.');
        return;
    }

    try {
        setLoadingCompany(true);
        const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${cleanCep}`);
        const data = await response.json();

        if (response.ok) {
            setCompanyData((prev: any) => ({
                ...prev,
                logradouro: data.street || prev.logradouro,
                bairro: data.neighborhood || prev.bairro,
                cidade: data.city || prev.cidade,
                uf: data.state || prev.uf,
                //ibge: data.ibge || prev.ibge, // BrasilAPI nem sempre retorna ibge na v2, mas se retornar ok
            }));
            Alert.alert('Sucesso', 'Endereço encontrado!');
        } else {
            Alert.alert('Erro', 'CEP não encontrado.');
        }
    } catch (error) {
        console.error('Erro ao buscar CEP:', error);
        Alert.alert('Erro', 'Falha ao buscar CEP. Verifique sua conexão.');
    } finally {
        setLoadingCompany(false);
    }
  };

  const handleBuscaCnpj = async () => {
    // Feedback imediato e robusto para Web
    if (Platform.OS === 'web') {
        window.alert("Consultando CNPJ... Aguarde.");
    } else {
        Alert.alert("Aguarde", "Consultando CNPJ...");
    }

    const cnpj = companyData.cnpj?.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

    if (!cnpj || cnpj.length !== 14) {
      if (Platform.OS === 'web') window.alert('CNPJ Inválido. Digite 14 caracteres.');
      else Alert.alert('CNPJ Inválido', 'Digite um CNPJ válido com 14 caracteres.');
      return;
    }

    try {
      setLoadingCompany(true);
      // Chama o backend que vai atuar como proxy para a BrasilAPI
      const response = await companyService.consultarCnpj(cnpj);
      const data = response.data;

      if (data) {
        setCompanyData((prev: any) => ({
          ...prev,
          razaoSocial: data.razaoSocial || prev.razaoSocial,
          nomeFantasia: data.nomeFantasia || prev.nomeFantasia,
          logradouro: data.logradouro || prev.logradouro,
          numero: data.numero || prev.numero,
          complemento: data.complemento || prev.complemento,
          bairro: data.bairro || prev.bairro,
          cidade: data.cidade || prev.cidade,
          uf: data.uf || prev.uf,
          cep: data.cep || prev.cep,
          ibge: data.ibge || prev.ibge, 
          telefone: data.telefone || prev.telefone,
          cnae: data.cnae || prev.cnae,
        }));
        
        const msg = "Dados encontrados e preenchidos!";
        if (Platform.OS === 'web') window.alert(msg);
        else Alert.alert("Sucesso", msg);

      } else {
        const msg = "Nenhum dado retornado.";
        if (Platform.OS === 'web') window.alert(msg);
        else Alert.alert("Atenção", msg);
      }
    } catch (error: any) {
      console.error("Erro ao buscar CNPJ:", error);
      const msg = error.response?.data?.error || "Erro ao consultar CNPJ.";
      if (Platform.OS === 'web') window.alert("Erro: " + msg);
      else Alert.alert("Erro", msg);
    } finally {
      setLoadingCompany(false);
    }
  };


  const handleEditPermissions = (userToEdit: UserPermissions) => {
    setIsCreating(false);
    setSelectedUser({ ...userToEdit });
    setSelectedRoleId(userToEdit.roleId || null);
    // Verificar se existe vínculo com funcionário (vem do include: { employee: true })
    const empLink = (userToEdit as any).employee; 
    setSelectedEmployeeId(empLink ? empLink.id : null);

    if (rolesList.length === 0) loadRoles(); 
    if (employeesList.length === 0) {
        // Load employees just in case they weren't loaded
        employeeService.getAll().then(res => setEmployeesList(res.data || [])).catch(console.error);
    }
    setModalVisible(true);
  };

  const handleAddUser = () => {
      setIsCreating(true);
      setSelectedUser({
          _id: '',
          nome: '',
          email: '',
          tipo: 'funcionario',
          ativa: true,
          permissoes: { produtos: false, funcionarios: false, clientes: false, vendas: true, relatorios: false, configuracoes: false },
          ativo: true
      } as any);
      setFormName('');
      setFormEmail('');
      setNewPassword('');
      setSelectedRoleId(null);
      setSelectedEmployeeId(null);
      setModalVisible(true);
  };

  const handleSavePermissions = async () => {
    if (!selectedUser) return;

    try {
      const payload: any = { 
          permissoes: selectedUser.permissoes, 
          roleId: selectedRoleId,
          funcionario: selectedEmployeeId
      };
      
      if (isCreating) {
          if (!formName || !formEmail || !newPassword) {
              Alert.alert('Erro', 'Preencha nome, email e senha.');
              return;
          }
          // Create
          await userService.create({
              nome: formName,
              email: formEmail,
              senha: newPassword,
              tipo: selectedUser.tipo, // Default funcionario
              ...payload
          });
          Alert.alert('Sucesso', 'Usuário criado com sucesso');
      } else {
        // Update
        await userService.update(selectedUser._id, payload);
        Alert.alert('Sucesso', 'Usuário atualizado com sucesso');
      }
      
      // Atualizar lista local
      loadUsers(); 
      
      setModalVisible(false);
      setSelectedUser(null);
      setSelectedEmployeeId(null);
    } catch (error: any) {
      console.error('Erro ao salvar permissões:', error);
      Alert.alert('Erro', 'Erro ao salvar permissões');
    }
  };


  const toggleUserStatus = async (userId: string, currentStatus: boolean) => {
    try {
      await userService.updateStatus(userId, !currentStatus);
      
      setUsers(users.map(u => 
        u._id === userId ? { ...u, ativo: !currentStatus } : u
      ));
      
      Alert.alert('Sucesso', `Usuário ${!currentStatus ? 'ativado' : 'desativado'} com sucesso`);
    } catch (error: any) {
      console.error('Erro ao alterar status do usuário:', error);
      Alert.alert('Erro', 'Erro ao alterar status do usuário');
    }
  };

  const updatePermission = (permission: keyof UserPermissions['permissoes'], value: boolean) => {
    if (!selectedUser) return;
    
    setSelectedUser({
      ...selectedUser,
      permissoes: {
        ...selectedUser.permissoes,
        [permission]: value,
      },
    });
  };

  const renderUserCard = (userItem: UserPermissions) => (
    <View key={userItem._id} style={styles.userCard}>
      <View style={styles.userHeader}>
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{userItem.nome}</Text>
          <Text style={styles.userEmail}>{userItem.email}</Text>
          <Text style={styles.userType}>
            {userItem.tipo === 'admin' ? 'Administrador' : 'Funcionário'}
          </Text>
        </View>
        
        <View style={styles.userActions}>
          <Switch
            value={userItem.ativo}
            onValueChange={(value) => toggleUserStatus(userItem._id, userItem.ativo)}
            trackColor={{ false: '#ccc', true: '#4CAF50' }}
          />
          
          {userItem.tipo === 'funcionario' && (
            <TouchableOpacity
              style={styles.editButton}
              onPress={() => handleEditPermissions(userItem)}
            >
              <SafeIcon name="settings" size={24} color="#2196F3" fallbackText="⚙️" />
            </TouchableOpacity>
          )}
        </View>
      </View>
      
      {userItem.tipo === 'funcionario' && (
        <View style={styles.permissionsPreview}>
          <Text style={styles.permissionsTitle}>Permissões:</Text>
          <View style={styles.permissionsList}>
            {Object.entries(userItem.permissoes).map(([key, value]) => (
              <View key={key} style={styles.permissionItem}>
                <SafeIcon 
                  name={value ? "checkmark-circle" : "close-circle"} 
                  size={16} 
                  color={value ? "#4CAF50" : "#f44336"} 
                  fallbackText={value ? "✓" : "×"}
                />
                <Text style={[styles.permissionText, { color: value ? "#4CAF50" : "#f44336" }]}>
                  {getPermissionLabel(key)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );

  const getPermissionLabel = (permission: string) => {
    const labels: { [key: string]: string } = {
      produtos: 'Produtos',
      funcionarios: 'Funcionários',
      clientes: 'Clientes',
      vendas: 'Vendas',
      relatorios: 'Relatórios',
      configuracoes: 'Configurações',
    };
    return labels[permission] || permission;
  };

  const getPermissionIcon = (permission: string) => {
    const icons: { [key: string]: string } = {
      produtos: 'cube',
      funcionarios: 'people',
      clientes: 'person',
      vendas: 'card',
      relatorios: 'bar-chart',
      configuracoes: 'settings',
    };
    return icons[permission] || 'help';
  };

  if (!isAdmin()) {
    return (
      <View style={styles.accessDenied}>
        <SafeIcon name="lock-closed" size={64} color="#ccc" fallbackText="🔒" />
        <Text style={styles.accessDeniedText}>Acesso Negado</Text>
        <Text style={styles.accessDeniedSubtext}>
          Apenas administradores podem acessar as configurações
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenIdentifier screenName="Admin - Configurações" />
      <ScrollView style={styles.content}>
        {/* Seção de Informações do Sistema */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Informações do Sistema</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <SafeIcon name="person-circle" size={24} color="#2196F3" fallbackText="👤" />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>Usuário Logado</Text>
                <Text style={styles.infoValue}>{user?.nome || user?.email}</Text>
              </View>
            </View>
            
            <View style={styles.infoRow}>
              <SafeIcon name="shield-checkmark" size={24} color="#4CAF50" fallbackText="✓" />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>Nível de Acesso</Text>
                <Text style={styles.infoValue}>Administrador</Text>
              </View>
            </View>
            
            <View style={styles.infoRow}>
              <SafeIcon name="time" size={24} color="#FF9800" fallbackText="⏱" />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>Último Login</Text>
                <Text style={styles.infoValue}>
                  {user?.ultimoLogin ? new Date(user.ultimoLogin).toLocaleString('pt-BR') : 'N/A'}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Seção de Gerenciamento de Usuários */}
        <View style={styles.section}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: 16, marginBottom: 16 }}>
            <Text style={{ ...styles.sectionTitle, marginBottom: 0 }}>Gerenciamento de Usuários</Text>
            <TouchableOpacity 
              onPress={() => handleAddUser()}
              style={{ backgroundColor: '#2196F3', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}
            >
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>+ Novo Usuário</Text>
            </TouchableOpacity>
          </View>
          
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#2196F3" />
              <Text style={styles.loadingText}>Carregando usuários...</Text>
            </View>
          ) : (
            users.map(renderUserCard)
          )}
        </View>

        {/* Seção de Configurações Gerais */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Configurações Gerais</Text>
          <View style={styles.settingsCard}>
            <TouchableOpacity 
              style={styles.settingItem}
              onPress={loadCompany}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="business" size={24} color="#2196F3" fallbackText="🏢" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Dados da Empresa</Text>
                  <Text style={styles.settingDescription}>
                    CNPJ, Endereço, Faturamento e NFC-e
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.settingItem}>
              <View style={styles.settingContent}>
                <SafeIcon name="notifications" size={24} color="#2196F3" fallbackText="🔔" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Notificações</Text>
                  <Text style={styles.settingDescription}>
                    Configurar notificações do sistema
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.settingItem}>
              <View style={styles.settingContent}>
                <SafeIcon name="cloud-upload" size={24} color="#4CAF50" fallbackText="⤴︎" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Backup</Text>
                  <Text style={styles.settingDescription}>
                    Configurar backup automático
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.settingItem}>
              <View style={styles.settingContent}>
                <SafeIcon name="shield" size={24} color="#FF9800" fallbackText="🛡" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Segurança</Text>
                  <Text style={styles.settingDescription}>
                    Configurações de segurança
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>

            <TouchableOpacity 
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#9C27B0' }]}
              onPress={() => router.push('/(tabs)/admin-perfis' as any)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="shield-checkmark" size={24} color="#9C27B0" fallbackText="🛡" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Perfis de Acesso (Cargos)</Text>
                  <Text style={styles.settingDescription}>
                    Criar cargos e definir permissões
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
            


            <TouchableOpacity 
              style={[styles.settingItem, loadingIdleConfig && { opacity: 0.5 }]}
              onPress={loadIdleConfig}
              disabled={loadingIdleConfig}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="timer" size={24} color="#F44336" fallbackText="⏱" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>
                    Tempo sem Consumo {loadingIdleConfig ? '(Carregando...)' : ''}
                  </Text>
                  <Text style={styles.settingDescription}>
                    Configurar cores por tempo de inatividade
                  </Text>
                </View>
              </View>
              {loadingIdleConfig ? <ActivityIndicator size="small" color="#F44336" /> : <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />}
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.settingItem}
              onPress={() => navigation.navigate('admin-smtp-config' as never)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="mail" size={24} color="#FF9800" fallbackText="📧" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Configuração de E-mail (SMTP)</Text>
                  <Text style={styles.settingDescription}>
                    Configurações para o sistema enviar e-mails
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.settingItem}
              onPress={() => navigation.navigate('admin-export-xml' as never)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="archive" size={24} color="#9C27B0" fallbackText="📦" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Exportar XMLs (NFC-e)</Text>
                  <Text style={styles.settingDescription}>
                    Compactar XMLs fiscais e enviar por e-mail
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.settingItem}
              onPress={() => navigation.navigate('TestScreen' as never)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="flask" size={24} color="#9C27B0" fallbackText="🧪" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Testes e Diagnóstico</Text>
                  <Text style={styles.settingDescription}>
                    Executar testes e verificar logs do sistema
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.settingItem}
              onPress={() => router.push('/configuracoes')}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="settings-sharp" size={24} color="#607D8B" fallbackText="⚙" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Configurações do App</Text>
                  <Text style={styles.settingDescription}>
                    Impressoras, WiFi, API, NFC-e e InfinitePay
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
          </View>
        </View>


        {/* ─── Seção de Contingência NFC-e ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Contingência NFC-e</Text>
          <View style={styles.settingsCard}>
            <TouchableOpacity
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#FF9800' }]}
              onPress={handleAbrirContingencia}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="warning" size={24} color="#FF9800" fallbackText="⚠" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Controle de Contingência</Text>
                  <Text style={styles.settingDescription}>
                    Ativar/desativar modo offline e gerenciar NFC-es pendentes
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── Seção InfinitePay (Pagamentos por Celular / InfiniteTap) ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>InfinitePay (Pagamentos por Celular)</Text>
          <View style={styles.settingsCard}>
            <View style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#00C853', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 16 }]}>
              <View style={[styles.settingContent, { flex: 1, paddingRight: 12 }]}>
                <SafeIcon name="card" size={24} color="#00C853" fallbackText="💳" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Habilitar InfinitePay / InfiniteTap</Text>
                  <Text style={styles.settingDescription}>
                    Aciona o app da InfinitePay no cartão para receber por aproximação (NFC) no celular
                  </Text>
                </View>
              </View>
              <Switch
                value={infinitePayEnabled}
                onValueChange={async (val) => {
                  setInfinitePayEnabledState(val);
                  await setInfinitePayEnabled(val);
                }}
                trackColor={{ false: '#ccc', true: '#A5D6A7' }}
                thumbColor={infinitePayEnabled ? '#00C853' : '#f4f3f4'}
              />
            </View>

            <View style={{ padding: 14, borderTopWidth: 1, borderColor: '#eee', backgroundColor: '#F9FFF9' }}>
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#2E7D32', marginBottom: 4 }}>
                Usuário ou Link da InfinitePay (para uso no iPhone/Safari):
              </Text>
              <TextInput
                placeholder="Ex: @meuestabelecimento ou seunome"
                value={infinitePayHandle}
                onChangeText={async (text) => {
                  setInfinitePayHandleState(text);
                  await setInfinitePayHandle(text);
                }}
                autoCapitalize="none"
                style={{
                  backgroundColor: '#fff',
                  borderWidth: 1,
                  borderColor: '#A5D6A7',
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  fontSize: 14,
                  color: '#333',
                  marginTop: 4,
                }}
              />
              <Text style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                Garante que o Safari no iPhone abra a página segura da InfinitePay com Apple Pay sem o erro de URL inválida. No Android, o app continuará abrindo direto por aproximação.
              </Text>
            </View>
          </View>
        </View>

        {/* ─── Seção da Reforma Tributária (IBS / CBS) ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Reforma Tributária 2026</Text>
          <View style={styles.settingsCard}>
            <TouchableOpacity
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#7C3AED' }]}
              onPress={handleAbrirReformaTributaria}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="calculator" size={24} color="#7C3AED" fallbackText="🧮" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Reforma Tributária (IBS / CBS)</Text>
                  <Text style={styles.settingDescription}>
                    Ativar/desativar no XML e personalizar códigos e alíquotas padrão (IBS, CBS e IS)
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── Seção: Servidor Fiscal (API-NFe) e Licença (KeyGuard) ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Servidor Fiscal & Licenciamento</Text>
          <View style={styles.settingsCard}>
            <TouchableOpacity
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#0288D1' }]}
              onPress={() => setApiNfeModalVisible(true)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="cloud-done" size={24} color="#0288D1" fallbackText="☁️" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Servidor Fiscal (API-NFe)</Text>
                  <Text style={styles.settingDescription}>
                    Configurar URL da api-nfe (local ou Locaweb), X-API-Key e contingência automática
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#7B1FA2', borderTopWidth: 1, borderTopColor: '#f0f0f0' }]}
              onPress={() => setKgModalVisible(true)}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="key" size={24} color="#7B1FA2" fallbackText="🔑" />
                <View style={styles.settingInfo}>
                  <Text style={styles.settingTitle}>Licença do Sistema (KeyGuard)</Text>
                  <Text style={styles.settingDescription}>
                    Conectar ao servidor KeyGuard, ativar chave de licença, iniciar Trial ou validar máquina
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#ccc" fallbackText="›" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── Seção: Zona de Manutenção / Reset da Base ─── */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: '#DC2626' }]}>Zona de Manutenção / Reset da Base</Text>
          <View style={[styles.settingsCard, { borderColor: '#FECACA', borderWidth: 1.5 }]}>
            <TouchableOpacity
              style={[styles.settingItem, { borderLeftWidth: 4, borderLeftColor: '#DC2626' }]}
              onPress={handleAbrirResetModal}
            >
              <View style={styles.settingContent}>
                <SafeIcon name="warning" size={24} color="#DC2626" fallbackText="⚠️" />
                <View style={styles.settingInfo}>
                  <Text style={[styles.settingTitle, { color: '#DC2626' }]}>Limpeza de Dados de Teste / Reset</Text>
                  <Text style={styles.settingDescription}>
                    Apagar movimentações (vendas, caixas, notas, logs) com backup automático prévio e proteção por senha
                  </Text>
                </View>
              </View>
              <SafeIcon name="chevron-forward" size={20} color="#DC2626" fallbackText="›" />
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {/* Modal de Controle de Contingência */}
      <Modal
        visible={contingenciaModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onShow={carregarStatusContingencia}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setContingenciaModalVisible(false)}>
              <Text style={styles.cancelButton}>Fechar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Contingência NFC-e</Text>
            <View style={{ width: 60 }} />
          </View>

          <ScrollView style={styles.modalContent}>
            {loadingContingencia ? (
              <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                <ActivityIndicator size="large" color="#FF9800" />
                <Text style={{ marginTop: 12, color: '#666' }}>Carregando...</Text>
              </View>
            ) : (
              <>
                {/* Status atual */}
                <View style={[contingenciaStyles.statusCard, {
                  backgroundColor: contingenciaStatus?.modoAtivo ? '#FFF3E0' : '#E8F5E9',
                  borderColor: contingenciaStatus?.modoAtivo ? '#FF9800' : '#4CAF50',
                }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <SafeIcon
                      name={contingenciaStatus?.modoAtivo ? 'warning' : 'checkmark-circle'}
                      size={28}
                      color={contingenciaStatus?.modoAtivo ? '#FF9800' : '#4CAF50'}
                      fallbackText={contingenciaStatus?.modoAtivo ? '⚠' : '✓'}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[contingenciaStyles.statusTitle, {
                        color: contingenciaStatus?.modoAtivo ? '#E65100' : '#2E7D32',
                      }]}>
                        {contingenciaStatus?.modoAtivo ? '🟡 Modo Contingência ATIVO' : '🟢 Modo Normal (Online)'}
                      </Text>
                      {contingenciaStatus?.modoAtivo && contingenciaStatus.dhCont && (
                        <Text style={contingenciaStyles.statusSub}>
                          Ativo desde: {new Date(contingenciaStatus.dhCont).toLocaleString('pt-BR')}
                        </Text>
                      )}
                      {contingenciaStatus?.modoAtivo && contingenciaStatus.xJust && (
                        <Text style={contingenciaStyles.statusSub}>
                          Motivo: {contingenciaStatus.xJust}
                        </Text>
                      )}
                    </View>
                  </View>
                </View>

                {/* Contadores */}
                <View style={contingenciaStyles.contadores}>
                  <View style={contingenciaStyles.contadorItem}>
                    <Text style={[contingenciaStyles.contadorNum, { color: '#FF9800' }]}>
                      {contingenciaStatus?.pendentes ?? '-'}
                    </Text>
                    <Text style={contingenciaStyles.contadorLabel}>Pendentes</Text>
                  </View>
                  <View style={contingenciaStyles.contadorItem}>
                    <Text style={[contingenciaStyles.contadorNum, { color: '#F44336' }]}>
                      {contingenciaStatus?.rejeitadas ?? '-'}
                    </Text>
                    <Text style={contingenciaStyles.contadorLabel}>Rejeitadas</Text>
                  </View>
                  <View style={contingenciaStyles.contadorItem}>
                    <Text style={[contingenciaStyles.contadorNum, { color: '#9C27B0' }]}>
                      {contingenciaStatus?.expiradas ?? '-'}
                    </Text>
                    <Text style={contingenciaStyles.contadorLabel}>Expiradas</Text>
                  </View>
                </View>

                {/* Ações */}
                {!contingenciaStatus?.modoAtivo ? (
                  <View style={contingenciaStyles.acaoSection}>
                    <Text style={contingenciaStyles.acaoTitulo}>Ativar Contingência</Text>
                    <Text style={contingenciaStyles.acaoDesc}>
                      Use apenas quando a SEFAZ estiver indisponível. As NFC-es serão geradas offline e transmitidas quando a conexão voltar.
                    </Text>
                    <TextInput
                      style={contingenciaStyles.input}
                      placeholder="Justificativa (mín. 15 caracteres)"
                      value={contingenciaJustificativa}
                      onChangeText={setContingenciaJustificativa}
                      multiline
                      numberOfLines={3}
                      maxLength={250}
                    />
                    <Text style={{ fontSize: 11, color: '#999', textAlign: 'right', marginTop: 2 }}>
                      {contingenciaJustificativa.length}/250
                    </Text>
                    <TouchableOpacity
                      style={[contingenciaStyles.btnAtivar, loadingContingencia && { opacity: 0.5 }]}
                      onPress={handleAtivarContingencia}
                      disabled={loadingContingencia}
                    >
                      <SafeIcon name="warning" size={18} color="#fff" fallbackText="⚠" />
                      <Text style={contingenciaStyles.btnText}>Ativar Modo Contingência</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={contingenciaStyles.acaoSection}>
                    <Text style={[contingenciaStyles.acaoTitulo, { color: '#C62828' }]}>
                      Desativar Contingência
                    </Text>
                    <Text style={contingenciaStyles.acaoDesc}>
                      Ao desativar, o sistema iniciará automaticamente a retransmissão das {contingenciaStatus?.pendentes || 0} NFC-e(s) pendentes para a SEFAZ.
                    </Text>
                    <TouchableOpacity
                      style={[contingenciaStyles.btnDesativar, loadingContingencia && { opacity: 0.5 }]}
                      onPress={handleDesativarContingencia}
                      disabled={loadingContingencia}
                    >
                      <SafeIcon name="cloud-upload" size={18} color="#fff" fallbackText="⬆" />
                      <Text style={contingenciaStyles.btnText}>Desativar e Iniciar Retransmissão</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Aviso importante */}
                <View style={contingenciaStyles.aviso}>
                  <SafeIcon name="information-circle" size={16} color="#1565C0" fallbackText="i" />
                  <Text style={contingenciaStyles.avisoText}>
                    NFC-es em contingência têm prazo de 24h para transmissão. Após esse prazo, serão marcadas como expiradas e deverão ser inutilizadas.
                  </Text>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal: Servidor Fiscal (API-NFe) */}
      <Modal
        visible={apiNfeModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onShow={carregarApiNfeConfig}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setApiNfeModalVisible(false)}>
              <Text style={styles.cancelButton}>Fechar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Servidor Fiscal (API-NFe)</Text>
            <TouchableOpacity onPress={handleSalvarApiNfe} disabled={savingApiNfe}>
              <Text style={[styles.saveButton, savingApiNfe && { opacity: 0.5 }]}>
                {savingApiNfe ? 'Salvando...' : 'Salvar'}
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent} contentContainerStyle={{ paddingBottom: 40 }}>
            {loadingApiNfe ? (
              <ActivityIndicator size="large" color="#0288D1" style={{ marginTop: 40 }} />
            ) : (
              <>
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>URL da API-NFe</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="http://127.0.0.1:3333 ou https://nfe.seudominio.com.br"
                    value={apiNfeUrl}
                    onChangeText={setApiNfeUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>X-API-Key (Chave ApiClient)</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Chave do ApiClient (appBarCashFb)"
                    value={apiNfeKey}
                    onChangeText={setApiNfeKey}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 12 }}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.inputLabel}>Contingência Automática (NFC-e)</Text>
                    <Text style={{ fontSize: 12, color: '#666' }}>
                      Emite em contingência offline (tpEmis=9) se a SEFAZ ficar fora do ar.
                    </Text>
                  </View>
                  <Switch
                    value={apiNfeAutoContingency}
                    onValueChange={setApiNfeAutoContingency}
                  />
                </View>

                {apiNfeTestMsg && (
                  <View style={{ padding: 12, borderRadius: 8, marginBottom: 12, backgroundColor: apiNfeTestMsg.ok ? '#E8F5E9' : '#FFEBEE' }}>
                    <Text style={{ color: apiNfeTestMsg.ok ? '#2E7D32' : '#C62828', fontSize: 13 }}>
                      {apiNfeTestMsg.ok ? '✅ ' : '⚠️ '}{apiNfeTestMsg.text}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={{ backgroundColor: '#0288D1', padding: 14, borderRadius: 8, alignItems: 'center', marginBottom: 10 }}
                  onPress={handleTestarApiNfe}
                  disabled={testingApiNfe}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                    {testingApiNfe ? 'Testando...' : 'Testar Conexão com API-NFe'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal: Licença do Sistema (KeyGuard) */}
      <Modal
        visible={kgModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onShow={carregarKeyGuardStatus}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setKgModalVisible(false)}>
              <Text style={styles.cancelButton}>Fechar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Licença (KeyGuard)</Text>
            <TouchableOpacity onPress={handleSalvarKeyGuard} disabled={kgLoading}>
              <Text style={[styles.saveButton, kgLoading && { opacity: 0.5 }]}>Salvar URL</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent} contentContainerStyle={{ paddingBottom: 40 }}>
            {kgStatus && (
              <View style={{ padding: 12, borderRadius: 8, marginBottom: 14, backgroundColor: kgStatus.valid ? '#E8F5E9' : '#FFEBEE' }}>
                <Text style={{ fontWeight: 'bold', color: kgStatus.valid ? '#2E7D32' : '#C62828' }}>
                  {!kgStatus.enforced ? 'Modo Opcional (KeyGuard sem URL)' : (kgStatus.valid ? '✅ Licença ATIVA' : `⚠️ ${kgStatus.error || 'Pendente'}`)}
                </Text>
                <Text style={{ fontSize: 11, color: '#555', marginTop: 4 }}>
                  Hardware ID: {kgStatus.hardwareId?.slice(0, 18)}... ({kgStatus.machineName})
                </Text>
                {kgStatus.license && (
                  <Text style={{ fontSize: 12, color: '#2E7D32', marginTop: 4 }}>
                    Plano: {kgStatus.license.plan} | Offline até: {new Date(kgStatus.license.offlineUntil).toLocaleDateString('pt-BR')}
                  </Text>
                )}
              </View>
            )}

            {kgFeedback && (
              <View style={{ padding: 12, borderRadius: 8, marginBottom: 12, backgroundColor: kgFeedback.ok ? '#E8F5E9' : '#FFEBEE' }}>
                <Text style={{ color: kgFeedback.ok ? '#2E7D32' : '#C62828', fontSize: 13, fontWeight: '600' }}>
                  {kgFeedback.ok ? '✅ ' : '⚠️ '}{kgFeedback.text}
                </Text>
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>URL do KeyGuard (vazio = desativado)</Text>
              <TextInput
                style={styles.textInput}
                placeholder="http://127.0.0.1:4100 ou https://licenca-api.seudominio.com.br"
                value={kgUrl}
                onChangeText={setKgUrl}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Slug do Produto</Text>
              <TextInput
                style={styles.textInput}
                placeholder="barcash"
                value={kgSlug}
                onChangeText={setKgSlug}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Chave de Licença</Text>
              <TextInput
                style={styles.textInput}
                placeholder="Ex: BAR-TEST-2026-0001"
                value={kgKey}
                onChangeText={setKgKey}
                autoCapitalize="characters"
                autoCorrect={false}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#7B1FA2', padding: 12, borderRadius: 8, alignItems: 'center' }}
                onPress={handleAtivarKeyGuard}
                disabled={kgLoading}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Ativar Chave</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#EDE7F6', padding: 12, borderRadius: 8, alignItems: 'center' }}
                onPress={handleValidarKeyGuard}
                disabled={kgLoading}
              >
                <Text style={{ color: '#7B1FA2', fontWeight: 'bold' }}>Revalidar</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>E-mail para Trial (opcional)</Text>
              <TextInput
                style={styles.textInput}
                placeholder="cliente@empresa.com.br"
                value={kgTrialEmail}
                onChangeText={setKgTrialEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#E5E7EB', padding: 12, borderRadius: 8, alignItems: 'center' }}
                onPress={handleTrialKeyGuard}
                disabled={kgLoading}
              >
                <Text style={{ color: '#111827', fontWeight: 'bold' }}>Iniciar Trial</Text>
              </TouchableOpacity>
              {kgStatus?.license && (
                <TouchableOpacity
                  style={{ flex: 1, backgroundColor: '#FEE2E2', padding: 12, borderRadius: 8, alignItems: 'center' }}
                  onPress={handleDesativarKeyGuard}
                  disabled={kgLoading}
                >
                  <Text style={{ color: '#DC2626', fontWeight: 'bold' }}>Desativar PC</Text>
                </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal de Reforma Tributária (IBS / CBS) */}
      <Modal
        visible={reformaModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onShow={carregarReformaConfig}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setReformaModalVisible(false)}>
              <Text style={styles.cancelButton}>Fechar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Reforma Tributária (IBS / CBS)</Text>
            <TouchableOpacity onPress={handleSalvarReforma} disabled={savingReforma}>
              <Text style={[styles.saveButton, savingReforma && { opacity: 0.5 }]}>
                {savingReforma ? 'Salvando...' : 'Salvar'}
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent} contentContainerStyle={{ paddingBottom: 40 }}>
            {loadingReforma ? (
              <ActivityIndicator size="large" color="#7C3AED" style={{ marginTop: 40 }} />
            ) : (
              <>
                {/* Banner Informativo */}
                <View style={{ backgroundColor: '#F3E8FF', borderRadius: 10, padding: 14, marginBottom: 16, borderLeftWidth: 4, borderLeftColor: '#7C3AED' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#6B21A8', marginBottom: 4 }}>
                    ℹ️ Reforma Tributária — Transição 2026 (NT 2025.002)
                  </Text>
                  <Text style={{ fontSize: 12, color: '#581C87', lineHeight: 18 }}>
                    Aqui você define se a NFC-e deve incluir as novas tags de IBS/CBS e quais os códigos fiscais e alíquotas padrão usados no cadastro de produtos. Se o seu estado ou a sua empresa (Simples Nacional) ainda não exigirem o destaque, mantenha o recurso desativado para garantir emissão normal sem rejeições.
                  </Text>
                </View>

                {/* Card 1: Habilitar no XML */}
                <View style={{ backgroundColor: '#fff', borderRadius: 10, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#E2E8F0' }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={{ fontSize: 15, fontWeight: '700', color: '#1E293B' }}>
                        Habilitar no XML da NFC-e
                      </Text>
                      <Text style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                        Gera as tags &lt;IBSCBS&gt; e &lt;IBSCBSTot&gt; ao transmitir notas à SEFAZ
                      </Text>
                    </View>
                    <Switch
                      value={reformaData.reformaTributariaAtiva}
                      onValueChange={(v) => setReformaData({ ...reformaData, reformaTributariaAtiva: v })}
                      trackColor={{ false: '#CBD5E1', true: '#7C3AED' }}
                    />
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '600', marginTop: 10, color: reformaData.reformaTributariaAtiva ? '#7C3AED' : '#64748B' }}>
                    {reformaData.reformaTributariaAtiva
                      ? '🟢 ATIVADO — XML incluirá tags da Reforma Tributária'
                      : '⚪ DESATIVADO — Emissão padrão NFC-e 4.00 (Normal online)'}
                  </Text>
                </View>

                {/* Card 2: Padrões IBS */}
                <View style={{ backgroundColor: '#fff', borderRadius: 10, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#E2E8F0' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#7C3AED', marginBottom: 12 }}>
                    Padrões de IBS (Imposto sobre Bens e Serviços)
                  </Text>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="CST IBS Padrão"
                        value={reformaData.defaultIbsCst}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultIbsCst: t })}
                        placeholder="410"
                        maxLength={3}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Classif. Trib. IBS"
                        value={reformaData.defaultIbsClassTrib}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultIbsClassTrib: t })}
                        placeholder="410031"
                        maxLength={6}
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Alíq. IBS Estadual (%)"
                        value={reformaData.defaultIbsAliquota}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultIbsAliquota: t })}
                        placeholder="0.00"
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Alíq. IBS Municipal (%)"
                        value={reformaData.defaultIbsAliquotaMun}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultIbsAliquotaMun: t })}
                        placeholder="0.00"
                        keyboardType="numeric"
                      />
                    </View>
                  </View>
                </View>

                {/* Card 3: Padrões CBS & IS */}
                <View style={{ backgroundColor: '#fff', borderRadius: 10, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#E2E8F0' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#E65100', marginBottom: 12 }}>
                    Padrões de CBS & Imposto Seletivo
                  </Text>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="CST CBS Padrão"
                        value={reformaData.defaultCbsCst}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultCbsCst: t })}
                        placeholder="410"
                        maxLength={3}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Classif. Trib. CBS"
                        value={reformaData.defaultCbsClassTrib}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultCbsClassTrib: t })}
                        placeholder="410031"
                        maxLength={6}
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Alíquota CBS (%)"
                        value={reformaData.defaultCbsAliquota}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultCbsAliquota: t })}
                        placeholder="0.00"
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <SimpleInput
                        label="Alíq. Imposto Seletivo (%)"
                        value={reformaData.defaultIsAliquota}
                        onChangeText={(t: string) => setReformaData({ ...reformaData, defaultIsAliquota: t })}
                        placeholder="0.00"
                        keyboardType="numeric"
                      />
                    </View>
                  </View>
                </View>

                {/* Botão Salvar */}
                <TouchableOpacity
                  style={{
                    backgroundColor: '#7C3AED',
                    paddingVertical: 14,
                    borderRadius: 8,
                    alignItems: 'center',
                    marginTop: 6,
                    marginBottom: 20,
                    opacity: savingReforma ? 0.6 : 1
                  }}
                  onPress={handleSalvarReforma}
                  disabled={savingReforma}
                >
                  <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>
                    {savingReforma ? 'Salvando...' : 'Salvar Configurações da Reforma'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal de Edição de Permissões */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setModalVisible(false)}>
              <Text style={styles.cancelButton}>Cancelar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Editar Permissões</Text>
            <TouchableOpacity onPress={handleSavePermissions}>
              <Text style={styles.saveButton}>Salvar</Text>
            </TouchableOpacity>
          </View>

          {selectedUser && (
            <ScrollView style={styles.modalContent}>
              <View style={styles.userInfoModal}>
                {isCreating ? (
                    <View style={{ width: '100%', marginBottom: 10 }}>
                       <Text style={styles.label}>Nome</Text>
                       <TextInput style={styles.inputField} value={formName} onChangeText={setFormName} placeholder="Nome do Usuário" />
                       
                       <Text style={[styles.label, {marginTop: 10}]}>Email (Login)</Text>
                       <TextInput style={styles.inputField} value={formEmail} onChangeText={setFormEmail} autoCapitalize="none" keyboardType="email-address" placeholder="email@exemplo.com" />
                       
                       <Text style={[styles.label, {marginTop: 10}]}>Senha</Text>
                       <TextInput style={styles.inputField} value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder="******" />
                       
                       <Text style={[styles.label, {marginTop: 10}]}>Tipo de Conta</Text>
                        <View style={{flexDirection: 'row', gap: 20, marginTop: 5}}>
                           <TouchableOpacity onPress={() => setSelectedUser({...selectedUser, tipo: 'funcionario'})} style={{ flexDirection: 'row', alignItems: 'center' }}>
                               <SafeIcon name={selectedUser.tipo === 'funcionario' ? 'radio-button-on' : 'radio-button-off'} size={20} color="#2196F3" fallbackText="O" />
                               <Text style={{marginLeft: 5, color: '#333'}}>Funcionário</Text>
                           </TouchableOpacity>
                           {isAdmin() && (
                            <TouchableOpacity onPress={() => setSelectedUser({...selectedUser, tipo: 'admin'})} style={{ flexDirection: 'row', alignItems: 'center' }}>
                               <SafeIcon name={selectedUser.tipo === 'admin' ? 'radio-button-on' : 'radio-button-off'} size={20} color="#2196F3" fallbackText="O" />
                               <Text style={{marginLeft: 5, color: '#333'}}>Administrador</Text>
                            </TouchableOpacity>
                           )}
                        </View>
                    </View>
                ) : (
                    <>
                        <Text style={styles.modalUserName}>{selectedUser.nome}</Text>
                        <Text style={styles.modalUserEmail}>{selectedUser.email}</Text>
                    </>
                )}
              </View>

              {/* Seletor de Funcionário Vinculado */}
              {selectedUser.tipo === 'funcionario' && (
              <View style={{ marginBottom: 20 }}>
                  <Text style={styles.label}>Vincular a Funcionário</Text>
                  <Text style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>
                    Vincule este login a um cadastro de funcionário para herdar cargo e dados.
                  </Text>
                  
                  <View style={{ maxHeight: 200, borderWidth: 1, borderColor: '#eee', borderRadius: 8 }}>
                      <ScrollView nestedScrollEnabled={true}>
                        <TouchableOpacity 
                            style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: '#eee' }}
                            onPress={() => setSelectedEmployeeId(null)}
                        >
                            <Text style={{ color: '#666' }}>-- Sem Vínculo --</Text>
                        </TouchableOpacity>
                        {employeesList.map(emp => (
                            <TouchableOpacity 
                                key={emp._id || (emp as any).id} 
                                style={{ 
                                    padding: 12, 
                                    borderBottomWidth: 1, 
                                    borderBottomColor: '#eee', 
                                    backgroundColor: String(selectedEmployeeId) === String(emp._id || (emp as any).id) ? '#E3F2FD' : '#fff' 
                                }}
                                onPress={() => setSelectedEmployeeId((emp as any).id || emp._id)}
                            >
                                <Text style={{ color: '#333', fontWeight: String(selectedEmployeeId) === String(emp._id || (emp as any).id) ? 'bold' : 'normal' }}>
                                    {emp.nome}
                                </Text>
                            </TouchableOpacity>
                        ))}
                      </ScrollView>
                  </View>
              </View>
              )}

              {/* Seletor de Perfil */}
              <View style={{ marginBottom: 20 }}>
                  <Text style={styles.label}>Perfil (Cargo)</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                      <TouchableOpacity 
                         onPress={() => setSelectedRoleId(null)}
                         style={{ 
                             padding: 8, 
                             borderRadius: 8, 
                             borderWidth: 1, 
                             borderColor: selectedRoleId === null ? '#2196F3' : '#ddd',
                             backgroundColor: selectedRoleId === null ? '#E3F2FD' : '#fff'
                         }}
                      >
                          <Text style={{ color: selectedRoleId === null ? '#2196F3' : '#666' }}>Personalizado</Text>
                      </TouchableOpacity>
                      
                      {rolesList.map(r => (
                          <TouchableOpacity 
                             key={r.id}
                             onPress={() => {
                                 setSelectedRoleId(r.id);
                                 // Opcional: Copiar permissoes do role para o usuario visualmente?
                                 // Sim, ajuda a visualizar.
                                 if (r.permissoes) {
                                     setSelectedUser(prev => prev ? ({ ...prev, permissoes: { ...(prev.permissoes), ...r.permissoes } }) : null);
                                 }
                             }}
                             style={{ 
                                 padding: 8, 
                                 borderRadius: 8, 
                                 borderWidth: 1, 
                                 borderColor: selectedRoleId === r.id ? '#2196F3' : '#ddd',
                                 backgroundColor: selectedRoleId === r.id ? '#E3F2FD' : '#fff'
                             }}
                          >
                              <Text style={{ color: selectedRoleId === r.id ? '#2196F3' : '#666' }}>{r.nome}</Text>
                          </TouchableOpacity>
                      ))}
                  </View>
                  <Text style={{ fontSize: 12, color: '#666', marginTop: 4 }}>
                     {selectedRoleId 
                        ? 'Permissões vinculadas ao perfil selecionado.' 
                        : 'Permissões definidas manualmente abaixo.'}
                  </Text>
              </View>

              <Text style={styles.permissionsHeader}>Permissões de Acesso</Text>
              
              {Object.entries(selectedUser.permissoes).map(([key, value]) => (
                <View key={key} style={styles.permissionRow}>
                  <View style={styles.permissionInfo}>
                    <SafeIcon 
                      name={getPermissionIcon(key) as any} 
                      size={24} 
                      color="#2196F3" 
                      fallbackText="✓" 
                    />
                    <View style={styles.permissionDetails}>
                      <Text style={styles.permissionLabel}>
                        {getPermissionLabel(key)}
                      </Text>
                      <Text style={styles.permissionDescription}>
                        {getPermissionDescription(key)}
                      </Text>
                    </View>
                  </View>
                  <Switch
                    value={value}
                    onValueChange={(newValue) => updatePermission(key as keyof UserPermissions['permissoes'], newValue)}
                    trackColor={{ false: '#ccc', true: '#2196F3' }}
                  />
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>

      {/* Modal de Cadastro de Empresa */}
      <Modal
        visible={companyModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCompanyModalVisible(false)}
      >
        <View style={styles.modalContainer}>
           <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setCompanyModalVisible(false)}>
              <Text style={styles.cancelButton}>Voltar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Dados da Empresa</Text>
            <TouchableOpacity onPress={handleSaveCompany}>
              <Text style={styles.saveButton}>Salvar</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent}>
            <Text style={styles.sectionHeader}>1. Identificação</Text>
            <SimpleInput error={!companyData.razaoSocial || String(companyData.razaoSocial).trim() === ''} label="Razão Social *" value={companyData.razaoSocial} onChangeText={(t: string) => setCompanyData({...companyData, razaoSocial: t})} />
            <SimpleInput error={!companyData.nomeFantasia || String(companyData.nomeFantasia).trim() === ''} label="Nome Fantasia *" value={companyData.nomeFantasia} onChangeText={(t: string) => setCompanyData({...companyData, nomeFantasia: t})} />
            <View style={{ marginBottom: 16 }}>
                <Text style={styles.inputLabel}>CNPJ *</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                        <TextInput 
                            style={[styles.inputField, (!companyData.cnpj || String(companyData.cnpj).trim() === '') && { borderColor: 'red', borderWidth: 1 }]}
                            value={companyData.cnpj} 
                            onChangeText={(t) => setCompanyData({...companyData, cnpj: t.toUpperCase()})} 
                            keyboardType="default"
                            autoCapitalize="characters"
                            placeholder="00.000.000/0000-00"
                            maxLength={18}
                        />
                    </View>
                    {Platform.OS === 'web' ? (
                        // Solução Web: Botão HTML Nativo para garantir clique no Modal
                        // @ts-ignore
                        <button 
                            onClick={(e) => { e.preventDefault(); handleBuscaCnpj(); }}
                            style={{ 
                                marginLeft: 4, 
                                width: 50, 
                                height: 50, 
                                backgroundColor: '#4CAF50', 
                                border: 'none', 
                                borderRadius: 8, 
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                zIndex: 99999
                            }}
                        >
                            <div style={{ pointerEvents: 'none', display: 'flex' }}>
                                <SafeIcon name="search" size={20} color="#fff" fallbackText="🔍" />
                            </div>
                        </button>

                    ) : (
                        // Solução Native: TouchableOpacity padrão
                        <TouchableOpacity 
                            style={{ 
                                backgroundColor: '#4CAF50', 
                                justifyContent: 'center', 
                                alignItems: 'center', 
                                borderRadius: 8,
                                width: 50,
                                height: 50,
                                marginLeft: 4
                            }}
                            onPress={handleBuscaCnpj}
                        >
                            <SafeIcon name="search" size={20} color="#fff" fallbackText="🔍" />
                        </TouchableOpacity>
                    )}




                </View>
            </View>

            <SimpleInput label="Inscrição Estadual" value={companyData.inscricaoEstadual} onChangeText={(t: string) => setCompanyData({...companyData, inscricaoEstadual: t})} placeholder="Isento se vazio" />
            <SimpleInput label="Inscrição Municipal" value={companyData.inscricaoMunicipal} onChangeText={(t: string) => setCompanyData({...companyData, inscricaoMunicipal: t})} />

            <Text style={styles.sectionHeader}>2. Endereço Fiscal</Text>
            <View style={{ marginBottom: 12 }}>
                <Text style={styles.inputLabel}>CEP *</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                        <TextInput 
 
                            style={[styles.inputField, (!companyData.cep || String(companyData.cep).trim() === '') && { borderColor: 'red', borderWidth: 1 }]}
                            value={companyData.cep} 
                            onChangeText={(t) => setCompanyData({...companyData, cep: t})} 
                            keyboardType="numeric"
                            placeholder="00000-000"
                            maxLength={9}
                        />
                    </View>
                    <TouchableOpacity 
                        style={{ backgroundColor: '#2196F3', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderRadius: 8 }}
                        onPress={() => fetchAddressByCep(companyData.cep || '')}
                    >
                         <SafeIcon name="search" size={20} color="#fff" fallbackText="🔍" />
                    </TouchableOpacity>
                </View>
            </View>
            <SimpleInput error={!companyData.logradouro || String(companyData.logradouro).trim() === ''} label="Logradouro *" value={companyData.logradouro} onChangeText={(t: string) => setCompanyData({...companyData, logradouro: t})} />
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 1}}><SimpleInput error={!companyData.numero || String(companyData.numero).trim() === ''} label="Número *" value={companyData.numero} onChangeText={(t: string) => setCompanyData({...companyData, numero: t})} /></View>
                <View style={{flex: 2}}><SimpleInput error={!companyData.bairro || String(companyData.bairro).trim() === ''} label="Bairro *" value={companyData.bairro} onChangeText={(t: string) => setCompanyData({...companyData, bairro: t})} /></View>
            </View>
            <SimpleInput label="Complemento" value={companyData.complemento} onChangeText={(t: string) => setCompanyData({...companyData, complemento: t})} />
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 2}}><SimpleInput error={!companyData.cidade || String(companyData.cidade).trim() === ''} label="Cidade *" value={companyData.cidade} onChangeText={(t: string) => setCompanyData({...companyData, cidade: t})} /></View>
                <View style={{flex: 1}}><SimpleInput error={!companyData.uf || String(companyData.uf).trim() === ''} label="UF *" value={companyData.uf} onChangeText={(t: string) => setCompanyData({...companyData, uf: t})} maxLength={2} /></View>
            </View>
            <SimpleInput error={!companyData.ibge || String(companyData.ibge).trim() === ''} label="Cód. Município IBGE *" value={companyData.ibge} onChangeText={(t: string) => setCompanyData({...companyData, ibge: t})} keyboardType="numeric" />


            <Text style={styles.sectionHeader}>3. Contato</Text>
            <SimpleInput label="Telefone Principal" value={companyData.telefone} onChangeText={(t: string) => setCompanyData({...companyData, telefone: t})} keyboardType="phone-pad" />
            <SimpleInput label="Email Principal" value={companyData.email} onChangeText={(t: string) => setCompanyData({...companyData, email: t})} keyboardType="email-address" />
            <SimpleInput label="WhatsApp (Opcional)" value={companyData.whatsapp} onChangeText={(t: string) => setCompanyData({...companyData, whatsapp: t})} keyboardType="phone-pad" />

            <Text style={styles.sectionHeader}>4. Dados Fiscais (NFC-e)</Text>
            <Text style={styles.inputLabel}>Regime Tributário</Text>
             <View style={styles.radioGroup}>
                {[
                  { value: 'simples_nacional', label: 'SIMPLES NACIONAL' },
                  { value: 'simples_nacional_mei', label: 'MEI' },
                  { value: 'lucro_presumido', label: 'LUCRO PRESUMIDO' },
                  { value: 'lucro_real', label: 'LUCRO REAL' },
                ].map(({ value: opt, label }) => (
                    <TouchableOpacity key={opt} style={[styles.radioBtn, companyData.regimeTributario === opt && styles.radioBtnSelected]} onPress={() => setCompanyData({...companyData, regimeTributario: opt})}>
                        <Text style={[styles.radioText, companyData.regimeTributario === opt && styles.radioTextSelected]}>{label}</Text>
                    </TouchableOpacity>
                ))}
            </View>
            <SimpleInput label="CNAE Principal" value={companyData.cnae} onChangeText={(t: string) => setCompanyData({...companyData, cnae: t})} />
            <View style={styles.switchRow}>
                <Text style={styles.inputLabel}>Contribuinte ICMS?</Text>
                <Switch value={companyData.contribuinteIcms !== false} onValueChange={(v) => setCompanyData({...companyData, contribuinteIcms: v})} />
            </View>
            <View style={styles.switchRow}>
                <Text style={styles.inputLabel}>Ambiente de Produção? (NFC-e)</Text>
                <Switch trackColor={{false: '#FF9800', true: '#4CAF50'}} value={companyData.ambienteFiscal === 'producao'} onValueChange={(v) => setCompanyData({...companyData, ambienteFiscal: v ? 'producao' : 'homologacao'})} />
            </View>
            <Text style={{fontSize: 12, color: '#666', marginBottom: 10, textAlign: 'right'}}>{companyData.ambienteFiscal === 'producao' ? 'PRODUÇÃO (Válido)' : 'HOMOLOGAÇÃO (Teste)'}</Text>


            <Text style={styles.sectionHeader}>5. Emissão e Impressão</Text>
            <SimpleInput label="Nome Fantasia na Impressão" value={companyData.nomeImpressao} onChangeText={(t: string) => setCompanyData({...companyData, nomeImpressao: t})} />
            <SimpleInput label="Mensagem Rodapé NFC-e" value={companyData.mensagemRodape} onChangeText={(t: string) => setCompanyData({...companyData, mensagemRodape: t})} />
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 1}}><SimpleInput label="Série NFC-e" value={String(companyData.serieNfce || '1')} onChangeText={(t: string) => setCompanyData({...companyData, serieNfce: t})} keyboardType="numeric" /></View>
                <View style={{flex: 1}}><SimpleInput label="Nº Inicial" value={String(companyData.numeroInicialNfce || '1')} onChangeText={(t: string) => setCompanyData({...companyData, numeroInicialNfce: t})} keyboardType="numeric" /></View>
            </View>

            <Text style={styles.sectionHeader}>6. Configuração Fidelidade</Text>
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 1}}><SimpleInput label="Cashback (%)" value={String(companyData.cashbackPercent || '5.00')} onChangeText={(t: string) => setCompanyData({...companyData, cashbackPercent: t})} keyboardType="numeric" placeholder="5.00" /></View>
                <View style={{flex: 1}}><SimpleInput label="Pontos por R$" value={String(companyData.pointsPerCurrency || '1.00')} onChangeText={(t: string) => setCompanyData({...companyData, pointsPerCurrency: t})} keyboardType="numeric" placeholder="1.00" /></View>
            </View>
            <View style={{flexDirection: 'row', gap: 10, marginTop: 10}}>
                <View style={{flex: 1}}><SimpleInput label="Pontos Para Resgate" value={String(companyData.pontosParaResgate || '0')} onChangeText={(t: string) => setCompanyData({...companyData, pontosParaResgate: t})} keyboardType="numeric" placeholder="100" /></View>
                <View style={{flex: 1}}><SimpleInput label="Valor Resgate (R$)" value={String(companyData.valorResgate || '0.00')} onChangeText={(t: string) => setCompanyData({...companyData, valorResgate: t})} keyboardType="numeric" placeholder="5.00" /></View>
            </View>

            <Text style={styles.sectionHeader}>7. Responsável Legal</Text>
            <SimpleInput label="Nome Completo" value={companyData.respNome} onChangeText={(t: string) => setCompanyData({...companyData, respNome: t})} />
            <SimpleInput label="CPF" value={companyData.respCpf} onChangeText={(t: string) => setCompanyData({...companyData, respCpf: t})} />
            <SimpleInput label="Cargo" value={companyData.respCargo} onChangeText={(t: string) => setCompanyData({...companyData, respCargo: t})} />
            <SimpleInput label="Email Pessoal" value={companyData.respEmail} onChangeText={(t: string) => setCompanyData({...companyData, respEmail: t})} />

            <Text style={styles.sectionHeader}>8. Cobrança e Manutenção</Text>
            <SimpleInput label="Plano Contratado" value={companyData.plano} onChangeText={(t: string) => setCompanyData({...companyData, plano: t})} />
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 1}}><SimpleInput label="Valor Mensal" value={String(companyData.valorMensalidade || '')} onChangeText={(t: string) => setCompanyData({...companyData, valorMensalidade: t})} keyboardType="numeric" /></View>
                <View style={{flex: 1}}><SimpleInput label="Dia Vencimento" value={String(companyData.diaVencimento || '')} onChangeText={(t: string) => setCompanyData({...companyData, diaVencimento: t})} keyboardType="numeric" /></View>
            </View>
            <SimpleInput label="Data Início Cobrança" value={companyData.dataInicioCobranca ? new Date(companyData.dataInicioCobranca).toLocaleDateString('pt-BR') : ''} onChangeText={() => {}} placeholder="DD/MM/AAAA" editable={false} />
            <Text style={styles.inputLabel}>Forma de Pagamento</Text>
             <View style={styles.radioGroup}>
                {['pix', 'boleto', 'cartao'].map(opt => (
                    <TouchableOpacity key={opt} style={[styles.radioBtn, companyData.formaCobranca === opt && styles.radioBtnSelected]} onPress={() => setCompanyData({...companyData, formaCobranca: opt})}>
                        <Text style={[styles.radioText, companyData.formaCobranca === opt && styles.radioTextSelected]}>{opt.toUpperCase()}</Text>
                    </TouchableOpacity>
                ))}
            </View>
            <SimpleInput label="Email para Cobrança" value={companyData.emailCobranca} onChangeText={(t: string) => setCompanyData({...companyData, emailCobranca: t})} keyboardType="email-address" />

            <Text style={styles.sectionHeader}>9. Dados Bancários</Text>
            <SimpleInput label="Banco" value={companyData.banco} onChangeText={(t: string) => setCompanyData({...companyData, banco: t})} />
            <View style={{flexDirection: 'row', gap: 10}}>
                <View style={{flex: 1}}><SimpleInput label="Agência" value={companyData.agencia} onChangeText={(t: string) => setCompanyData({...companyData, agencia: t})} /></View>
                <View style={{flex: 1}}><SimpleInput label="Conta" value={companyData.conta} onChangeText={(t: string) => setCompanyData({...companyData, conta: t})} /></View>
            </View>
            <SimpleInput label="Chave PIX" value={companyData.chavePix} onChangeText={(t: string) => setCompanyData({...companyData, chavePix: t})} />

            <Text style={styles.sectionHeader}>9. Controle (Interno)</Text>
             <View style={styles.infoRow}>
               <SafeIcon name="calendar" size={20} color="#666" fallbackText="📅" />
               <Text style={{marginLeft: 10}}>Cadastro: {companyData.dataCadastro ? new Date(companyData.dataCadastro).toLocaleDateString('pt-BR') : 'Hoje'}</Text>
             </View>
             <SimpleInput label="Observações Internas" value={companyData.observacoes} onChangeText={(t: string) => setCompanyData({...companyData, observacoes: t})} multiline numberOfLines={3} style={[styles.inputField, {height: 80}]} />

             <View style={{height: 100}} /> 
          </ScrollView>
        </View>
      </Modal>

      {/* Modal de Configuração de Tempo Sem Consumo */}
      <Modal
        visible={idleTimeModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIdleTimeModalVisible(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setIdleTimeModalVisible(false)}>
              <Text style={styles.cancelButton}>Voltar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Tempo sem Consumo</Text>
            <TouchableOpacity onPress={handleSaveIdleConfig}>
              <Text style={styles.saveButton}>Salvar</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent}>
            <View style={styles.switchRow}>
                <Text style={styles.inputLabel}>Utilizar tempo sem consumo</Text>
                <Switch value={idleConfig.ativo} onValueChange={(v) => setIdleConfig({...idleConfig, ativo: v})} />
            </View>

             <View style={[styles.switchRow, { opacity: idleConfig.ativo ? 1 : 0.5 }]}>
                <Text style={styles.inputLabel}>Utilizar hora de inclusão</Text>
                <Switch 
                  value={idleConfig.usarHoraInclusao} 
                  onValueChange={(v) => setIdleConfig({...idleConfig, usarHoraInclusao: v})} 
                  disabled={!idleConfig.ativo}
                  trackColor={{false: '#ccc', true: '#2196F3'}}
                />
            </View>
             <Text style={styles.helperText}>
               Se marcado, usa a hora de abertura quando não houver pedidos. Caso contrário, só conta após o primeiro pedido.
             </Text>

            <Text style={[styles.sectionHeader, { marginTop: 20 }]}>Estágios de Tempo e Cores</Text>
            <Text style={styles.helperText}>
              Formato HH:MM:SS (Horas:Minutos:Segundos) — Ex.: 00:00:10 (10 seg), 00:01:00 (1 min), 00:45:00 (45 min), 01:00:00 (1 hora).
            </Text>
            {idleConfig.estagios && idleConfig.estagios.map((estagio: any, index: number) => (
               <View key={index} style={[styles.estagioRow, { opacity: idleConfig.ativo ? 1 : 0.5 }]}>
                  <Text style={styles.estagioLabel}>Estágio {index + 1}:</Text>
                  
                  <View style={styles.timeInputContainer}>
                     <TextInput
                       style={styles.timeInput}
                       value={estagio.tempo}
                       onChangeText={(text) => {
                         const newEstagios = [...idleConfig.estagios];
                         newEstagios[index].tempo = text;
                         setIdleConfig({...idleConfig, estagios: newEstagios});
                       }}
                       placeholder="HH:MM:SS"
                       maxLength={8}
                       editable={idleConfig.ativo}
                     />
                  </View>

                  <Text style={{marginHorizontal: 8}}>Cor</Text>
                  <View style={styles.colorPickerContainer}>
                      <TextInput
                          style={[styles.colorInput, { backgroundColor: estagio.cor }]}
                           value={estagio.cor}
                           onChangeText={(text) => {
                             const newEstagios = [...idleConfig.estagios];
                             newEstagios[index].cor = text;
                             setIdleConfig({...idleConfig, estagios: newEstagios});
                           }}
                           editable={idleConfig.ativo}
                      />
                       {/* Predefined Colors Dropdown could go here, for now simple hex input or preset list */}
                      <View style={styles.colorPresets}>
                          {['#FDE047', '#FDBA74', '#FB923C', '#FCA5A5', '#86EFAC', '#93C5FD'].map(c => (
                              <TouchableOpacity 
                                  key={c}
                                  style={[styles.colorPreset, { backgroundColor: c }]}
                                  onPress={() => {
                                      if(!idleConfig.ativo) return;
                                      const newEstagios = [...idleConfig.estagios];
                                      newEstagios[index].cor = c;
                                      setIdleConfig({...idleConfig, estagios: newEstagios});
                                  }}
                              />
                          ))}
                      </View>
                  </View>
               </View>
            ))}

            <View style={{height: 50}} />
          </ScrollView>
        </View>
      </Modal>

      {/* Modal de Limpeza de Movimentações / Reset da Base */}
      <Modal
        visible={modalResetVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => !resetLoading && setModalResetVisible(false)}
      >
        <View style={resetStyles.modalOverlay}>
          <View style={resetStyles.modalContainer}>
            {/* Header */}
            <View style={resetStyles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <SafeIcon name="warning" size={24} color="#DC2626" fallbackText="⚠️" />
                <Text style={resetStyles.modalTitle}>Limpeza de Movimentações da Base</Text>
              </View>
              <TouchableOpacity
                onPress={() => !resetLoading && setModalResetVisible(false)}
                disabled={resetLoading}
                style={{ padding: 4 }}
              >
                <SafeIcon name="close" size={24} color="#666" fallbackText="✕" />
              </TouchableOpacity>
            </View>

            <ScrollView style={resetStyles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Aviso de Segurança */}
              <View style={resetStyles.warningBox}>
                <SafeIcon name="shield-checkmark" size={22} color="#DC2626" fallbackText="🛡️" />
                <Text style={resetStyles.warningText}>
                  Esta rotina apaga apenas as movimentações selecionadas para iniciar a operação real do bar/restaurante.
                  {'\n\n'}
                  <Text style={{ fontWeight: 'bold' }}>PRESERVADOS:</Text> Produtos, Categorias, Setores, Funcionários, Perfis, Mesas cadastradas e Configurações da Empresa continuarão 100% intactos.
                </Text>
              </View>

              {/* Seletor de Bases para Apagar */}
              <Text style={resetStyles.sectionHeader}>1. Selecione o que deseja apagar:</Text>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Vendas e Comandas</Text>
                  <Text style={resetStyles.optionDesc}>Apaga histórico de vendas, itens lançados e desocupa todas as mesas.</Text>
                </View>
                <Switch
                  value={resetOptions.sales}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, sales: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Caixas e Movimentações Financeiras</Text>
                  <Text style={resetStyles.optionDesc}>Apaga histórico de abertura, fechamento e sangrias/suprimentos de caixa.</Text>
                </View>
                <Switch
                  value={resetOptions.caixa}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, caixa: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Histórico de Movimentações de Estoque</Text>
                  <Text style={resetStyles.optionDesc}>Apaga registros de entradas, saídas e movimentações no estoque.</Text>
                </View>
                <Switch
                  value={resetOptions.stockMovements}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, stockMovements: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={[resetStyles.optionRow, { backgroundColor: '#FEF2F2' }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[resetStyles.optionTitle, { color: '#B91C1C' }]}>Zerar Saldo Atual de Estoque dos Produtos</Text>
                  <Text style={resetStyles.optionDesc}>Zera as quantidades em estoque de todos os produtos para recontagem do zero (padrão: NÃO).</Text>
                </View>
                <Switch
                  value={resetOptions.zeroProductStock}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, zeroProductStock: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Histórico de Notas Fiscais (NFC-e)</Text>
                  <Text style={resetStyles.optionDesc}>Apaga histórico de notas emitidas e eventos fiscais locais.</Text>
                </View>
                <Switch
                  value={resetOptions.nfce}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, nfce: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Filas de Impressão e Logs WhatsApp</Text>
                  <Text style={resetStyles.optionDesc}>Apaga histórico de pedidos impressos na cozinha e mensagens enviadas.</Text>
                </View>
                <Switch
                  value={resetOptions.logs}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, logs: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              <View style={resetStyles.optionRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={resetStyles.optionTitle}>Clientes Cadastrados</Text>
                  <Text style={resetStyles.optionDesc}>Apaga cadastro de clientes (opcional, recomendado manter desmarcado).</Text>
                </View>
                <Switch
                  value={resetOptions.customers}
                  onValueChange={(val) => setResetOptions({ ...resetOptions, customers: val })}
                  trackColor={{ false: '#ccc', true: '#EF4444' }}
                />
              </View>

              {/* Autenticação e Confirmação */}
              <Text style={resetStyles.sectionHeader}>2. Autenticação e Confirmação Obrigatória:</Text>

              <View style={resetStyles.authBox}>
                <Text style={resetStyles.inputLabel}>Usuário ou Email do Administrador:</Text>
                <TextInput
                  style={resetStyles.input}
                  value={resetUsername}
                  onChangeText={setResetUsername}
                  placeholder="Ex: admin ou admin@barapp.com"
                  autoCapitalize="none"
                />

                <Text style={resetStyles.inputLabel}>Senha do Administrador:</Text>
                <TextInput
                  style={resetStyles.input}
                  value={resetPassword}
                  onChangeText={setResetPassword}
                  placeholder="Digite a senha de administrador"
                  secureTextEntry
                />

                <Text style={[resetStyles.inputLabel, { color: '#B91C1C' }]}>
                  Digite exatamente a palavra <Text style={{ fontWeight: 'bold' }}>ZERAR</Text> para confirmar:
                </Text>
                <TextInput
                  style={[resetStyles.input, { borderColor: '#EF4444', fontWeight: 'bold', letterSpacing: 2 }]}
                  value={resetConfirmWord}
                  onChangeText={setResetConfirmWord}
                  placeholder="ZERAR"
                  autoCapitalize="characters"
                />

                <View style={resetStyles.backupNotice}>
                  <SafeIcon name="cloud-download" size={20} color="#1565C0" fallbackText="💾" />
                  <Text style={resetStyles.backupNoticeText}>
                    Antes de qualquer exclusão, um backup completo (.sql) será salvo no servidor e baixado automaticamente no seu navegador.
                  </Text>
                </View>
              </View>

              {/* Botão de Execução */}
              <TouchableOpacity
                style={[
                  resetStyles.executeBtn,
                  (resetConfirmWord.trim().toUpperCase() !== 'ZERAR' || !resetUsername.trim() || !resetPassword.trim() || resetLoading)
                    ? { backgroundColor: '#FCA5A5', opacity: 0.7 }
                    : { backgroundColor: '#DC2626' }
                ]}
                onPress={handleExecuteReset}
                disabled={resetConfirmWord.trim().toUpperCase() !== 'ZERAR' || !resetUsername.trim() || !resetPassword.trim() || resetLoading}
              >
                {resetLoading ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ActivityIndicator color="#fff" />
                    <Text style={resetStyles.executeBtnText}>Gerando Backup & Limpando...</Text>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <SafeIcon name="trash" size={20} color="#fff" fallbackText="🗑️" />
                    <Text style={resetStyles.executeBtnText}>Executar Limpeza Segura & Baixar Backup</Text>
                  </View>
                )}
              </TouchableOpacity>

              <View style={{ height: 40 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const getPermissionDescription = (permission: string) => {
  const descriptions: { [key: string]: string } = {
    produtos: 'Gerenciar produtos, categorias e estoque',
    funcionarios: 'Gerenciar funcionários e suas informações',
    clientes: 'Gerenciar clientes e seus dados',
    vendas: 'Realizar vendas e gerenciar pedidos',
    relatorios: 'Visualizar relatórios e estatísticas',
    configuracoes: 'Acessar configurações do sistema',
  };
  return descriptions[permission] || '';
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  content: {
    flex: 1,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 16,
    paddingHorizontal: 16,
  },
  infoCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  infoContent: {
    marginLeft: 12,
    flex: 1,
  },
  infoLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
  },
  helperText: {
    fontSize: 12,
    color: '#666',
    marginLeft: 16,
    marginBottom: 10,
    marginTop: -8,
  },
  estagioRow: {
    flexDirection: 'column',
    marginBottom: 16,
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#eee'
  },
  estagioLabel: {
    fontWeight: 'bold',
    marginBottom: 8,
    fontSize: 14, 
    color: '#333'
  },
  timeInputContainer: {
      marginBottom: 8
  },
  timeInput: {
      borderWidth: 1,
      borderColor: '#ccc',
      borderRadius: 4,
      padding: 8,
      fontSize: 16,
      width: 120,
      textAlign: 'center'
  },
  colorPickerContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8
  },
  colorInput: {
       borderWidth: 1,
       borderColor: '#ccc',
       borderRadius: 4,
       padding: 8,
       width: 100,
       textAlign: 'center',
       color: '#fff',
       textShadowColor: 'rgba(0,0,0,0.5)',
       textShadowOffset: { width: 1, height: 1 },
       textShadowRadius: 1,
       fontWeight: 'bold'
  },
  colorPresets: {
      flexDirection: 'row',
      gap: 5
  },
  colorPreset: {
      width: 30,
      height: 30,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: '#ddd'
  },

  userCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    padding: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  userHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  userEmail: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  userType: {
    fontSize: 12,
    color: '#2196F3',
    fontWeight: '500',
  },
  userActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editButton: {
    marginLeft: 12,
    padding: 8,
  },
  permissionsPreview: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    paddingTop: 12,
  },
  permissionsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  permissionsList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  permissionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
    marginBottom: 4,
  },
  permissionText: {
    fontSize: 12,
    marginLeft: 4,
  },
  settingsCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    borderRadius: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  settingContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  settingInfo: {
    marginLeft: 12,
    flex: 1,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 4,
  },
  settingDescription: {
    fontSize: 14,
    color: '#666',
  },
  loadingContainer: {
    padding: 32,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
  accessDenied: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  accessDeniedText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#666',
    marginTop: 16,
  },
  accessDeniedSubtext: {
    fontSize: 16,
    color: '#888',
    textAlign: 'center',
    marginTop: 8,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  cancelButton: {
    fontSize: 16,
    color: '#666',
  },
  saveButton: {
    fontSize: 16,
    color: '#2196F3',
    fontWeight: '600',
  },
  modalContent: {
    flex: 1,
    padding: 16,
  },
  userInfoModal: {
    alignItems: 'center',
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalUserName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  modalUserEmail: {
    fontSize: 16,
    color: '#666',
  },
  permissionsHeader: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 16,
  },
  permissionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  permissionInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  permissionDetails: {
    marginLeft: 12,
    flex: 1,
  },
  permissionLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 4,
  },
  permissionDescription: {
    fontSize: 14,
    color: '#666',
  },
  // Novos estilos para formulário
  sectionHeader: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2196F3',
    marginTop: 20,
    marginBottom: 10,
    paddingBottom: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#555',
    marginBottom: 4,
  },
  inputGroup: {
    marginBottom: 12,
  },
  inputLabel: {
    fontSize: 14,
    color: '#333',
    marginBottom: 4,
    fontWeight: '500',
  },
  pickerButton: {
    backgroundColor: '#f9f9f9',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  pickerButtonText: {
    fontSize: 16,
    color: '#333'
  },
  pickerDropdown: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#eee',
    borderRadius: 8,
    marginTop: -8,
    marginBottom: 12,
    maxHeight: 200
  },
  pickerItem: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f9f9f9'
  },
  pickerItemText: {
    fontSize: 16,
    color: '#666'
  },
  inputField: {
    backgroundColor: '#f9f9f9',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    color: '#333',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 8,
  },
  radioGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  radioBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#ccc',
    backgroundColor: '#fff',
  },
  radioBtnSelected: {
    backgroundColor: '#2196F3',
    borderColor: '#2196F3',
  },
  radioText: {
    color: '#666',
    fontSize: 12,
  },
  radioTextSelected: {
    color: '#fff',
    fontWeight: 'bold',
  },
});

// Componente auxiliar simples para Input
const SimpleInput = ({ label, value, onChangeText, error, style, ...props }: any) => (
  <View style={styles.inputGroup}>
    <Text style={styles.inputLabel}>{label}</Text>
    <TextInput 
      style={[styles.inputField, error && { borderColor: 'red', borderWidth: 1 }, style]}
      value={value || ''}
      onChangeText={onChangeText}
      placeholderTextColor="#999"
      {...props}
    />
  </View>
);
// Precisamos garantir que TextInput venha do escopo certo, mas como não posso mexer nos imports do topo facilmente agora, 
// vou usar o TextInput global do React Native que já deve estar importado ou será necessário adicionar.
// Vou assumir que TextInput está importado ou vou adicionar ele no topo.
// ESPERE: `TextInput` NÃO está importado no topo do arquivo original pelo que vejo nas linhas 1-12.
// Preciso adicionar TextInput nos imports.

// ─── Estilos do Modal de Contingência ─────────────────────────────────────────
const contingenciaStyles = StyleSheet.create({
  statusCard: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  statusTitle: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  statusSub: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  contadores: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    paddingVertical: 16,
    marginBottom: 16,
  },
  contadorItem: {
    alignItems: 'center',
  },
  contadorNum: {
    fontSize: 26,
    fontWeight: 'bold',
  },
  contadorLabel: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  acaoSection: {
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  acaoTitulo: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  acaoDesc: {
    fontSize: 13,
    color: '#666',
    lineHeight: 18,
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: '#333',
    minHeight: 70,
    textAlignVertical: 'top',
    marginBottom: 4,
  },
  btnAtivar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FF9800',
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 8,
  },
  btnDesativar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1565C0',
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 8,
  },
  btnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 15,
  },
  aviso: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#E3F2FD',
    borderRadius: 10,
    padding: 12,
    marginBottom: 24,
  },
  avisoText: {
    flex: 1,
    fontSize: 12,
    color: '#1565C0',
    lineHeight: 17,
  },
});

const resetStyles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    width: '100%',
    maxWidth: 680,
    maxHeight: '90%',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FEF2F2',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#991B1B',
  },
  modalBody: {
    padding: 20,
  },
  warningBox: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    padding: 14,
    gap: 12,
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    color: '#7F1D1D',
    lineHeight: 18,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#1F2937',
    marginTop: 10,
    marginBottom: 12,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
  },
  optionDesc: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  authBox: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
  },
  backupNotice: {
    flexDirection: 'row',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    padding: 12,
    gap: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  backupNoticeText: {
    flex: 1,
    fontSize: 12,
    color: '#1E40AF',
    lineHeight: 16,
  },
  executeBtn: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  executeBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
});