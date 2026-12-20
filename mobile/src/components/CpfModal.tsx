import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Platform,
  KeyboardAvoidingView
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { customerService } from '../services/api';
import { validarDocumento, type ResultadoValidacao } from '../utils/cpfCnpjValidator';

interface CpfModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (data: { cpf: string; nome: string; endereco: string; id?: number }) => void;
  initialData?: { cpf?: string; nome?: string; endereco?: string; id?: number };
}

export default function CpfModal({ visible, onClose, onConfirm, initialData }: CpfModalProps) {
  const [cpf, setCpf] = useState('');
  const [nome, setNome] = useState('');
  const [endereco, setEndereco] = useState('');
  const [loading, setLoading] = useState(false);
  const [existingId, setExistingId] = useState<number | undefined>(undefined);
  const [validacao, setValidacao] = useState<ResultadoValidacao | null>(null);
  const [focusedField, setFocusedField] = useState<'cpf' | 'nome' | 'endereco' | null>(null);

  const cpfInputRef = useRef<TextInput>(null);
  const nomeInputRef = useRef<TextInput>(null);

  const formatarDocumentoVisual = (valor: string) => {
    const clean = (valor || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (clean.length <= 11) {
      if (clean.length <= 3) return clean;
      if (clean.length <= 6) return `${clean.slice(0, 3)}.${clean.slice(3)}`;
      if (clean.length <= 9) return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6)}`;
      return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
    }
    if (clean.length <= 12) {
      return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}`;
    }
    return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}-${clean.slice(12, 14)}`;
  };

  useEffect(() => {
    if (visible) {
      if (initialData) {
          setCpf(initialData.cpf || '');
          setNome(initialData.nome || '');
          setEndereco(initialData.endereco || '');
          setExistingId(initialData.id);
          // Foca no nome se já tiver CPF, se não no CPF.
          setTimeout(() => {
              if (initialData.cpf) nomeInputRef.current?.focus();
              else cpfInputRef.current?.focus();
          }, 100);
      } else {
          setCpf('');
          setNome('');
          setEndereco('');
          setExistingId(undefined);
          setValidacao(null);
          setTimeout(() => cpfInputRef.current?.focus(), 100);
      }
    }
  }, [visible, initialData]);

  // Função para buscar cliente ao digitar CPF (pode ser no onBlur ou após X dígitos)
  const handleCpfChange = async (text: string) => {
    // Remove caracteres especiais mantendo alfanuméricos em maiúsculo
    const rawIds = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    setCpf(rawIds);

    // Validação em tempo real quando tem tamanho completo
    if (rawIds.length === 11 || rawIds.length === 14) {
        const resultado = validarDocumento(rawIds);
        setValidacao(resultado);

        // Se o documento for válido, tenta buscar no cadastro
        if (resultado.valido) {
            if (loading) return;
            setLoading(true);
            try {
                const response = await customerService.getByCpf(rawIds);
                const customer = response.data;
                
                if (customer) {
                    setNome(customer.nome || '');
                    setEndereco(customer.endereco || '');
                    setExistingId(customer.id);
                }
            } catch (error) {
                setExistingId(undefined);
            } finally {
                setLoading(false);
            }
        }
    } else if (rawIds.length > 0 && rawIds.length < 11) {
        // Limpa validação enquanto digita (incompleto)
        setValidacao(null);
    } else if (rawIds.length === 0) {
        setValidacao(null);
    } else if (rawIds.length > 11 && rawIds.length < 14) {
        setValidacao({ valido: false, tipo: null, mensagem: 'CNPJ incompleto. Deve ter 14 caracteres.' });
    }
  };

  const handleConfirm = () => {
    const raw = (cpf || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const resultado = validarDocumento(raw);
    setValidacao(resultado);
    
    if (!resultado.valido) {
        if (Platform.OS === 'web') {
            window.alert(`Atenção: ${resultado.mensagem}`);
        } else {
            Alert.alert('Atenção', resultado.mensagem);
        }
        return;
    }
    
    // Retorna os dados para o pai processar (criar ou usar existente)
    onConfirm({
        cpf,
        nome,
        endereco,
        id: existingId
    });
  };

  // Handler para teclas de atalho (Web)
  useEffect(() => {
    if (Platform.OS === 'web' && visible) {
        const handleKeyDown = (e: any) => {
             if (e.key === 'F10') {
                 e.preventDefault();
                 handleConfirm();
             }
             if (e.key === 'Escape') {
                 e.preventDefault();
                 onClose();
             }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [visible, cpf, nome, endereco, existingId]); // Depedencies needed for closure variables in handleConfirm

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.container}>
          {/* Header moderno */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBadge}>
                <Ionicons name="person-outline" size={20} color="#15803D" />
              </View>
              <View>
                <Text style={styles.title}>Identificação do cliente</Text>
                <Text style={styles.subtitle}>Cupom Fiscal (NFC-e)</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={styles.content}>
            {existingId && !loading && (
              <View style={styles.foundBanner}>
                <Ionicons name="checkmark-circle" size={16} color="#15803D" />
                <Text style={styles.foundBannerText}>Cliente cadastrado encontrado</Text>
              </View>
            )}

            {/* CPF/CNPJ */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>CPF / CNPJ</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'cpf' && styles.inputWrapperFocused,
                  validacao && validacao.valido && styles.inputWrapperValid,
                  validacao && !validacao.valido && styles.inputWrapperInvalid,
                ]}
              >
                <Ionicons name="card-outline" size={18} color="#64748B" style={styles.inputIcon} />
                <TextInput
                  ref={cpfInputRef}
                  style={styles.input}
                  value={formatarDocumentoVisual(cpf)}
                  onChangeText={handleCpfChange}
                  onFocus={() => setFocusedField('cpf')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  placeholderTextColor="#94A3B8"
                  keyboardType="default"
                  autoCapitalize="characters"
                  maxLength={18}
                  onSubmitEditing={() => nomeInputRef.current?.focus()}
                />
                {loading && <ActivityIndicator size="small" color="#2563EB" style={{ marginLeft: 8 }} />}
                {validacao && validacao.valido && !loading && (
                  <Ionicons name="checkmark-circle" size={20} color="#16A34A" style={{ marginLeft: 8 }} />
                )}
                {validacao && !validacao.valido && !loading && (
                  <Ionicons name="close-circle" size={20} color="#DC2626" style={{ marginLeft: 8 }} />
                )}
              </View>
              {validacao && (
                <Text
                  style={[
                    styles.validationText,
                    { color: validacao.valido ? '#16A34A' : '#DC2626' },
                  ]}
                >
                  {validacao.mensagem}
                </Text>
              )}
            </View>

            {/* Nome */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Nome</Text>
                <Text style={styles.optionalTag}>Opcional</Text>
              </View>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'nome' && styles.inputWrapperFocused,
                ]}
              >
                <Ionicons name="person-outline" size={18} color="#64748B" style={styles.inputIcon} />
                <TextInput
                  ref={nomeInputRef}
                  style={styles.input}
                  value={nome}
                  onChangeText={setNome}
                  onFocus={() => setFocusedField('nome')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Nome completo ou Razão Social"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </View>

            {/* Endereço */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Endereço</Text>
                <Text style={styles.optionalTag}>Opcional</Text>
              </View>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'endereco' && styles.inputWrapperFocused,
                ]}
              >
                <Ionicons name="location-outline" size={18} color="#64748B" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={endereco}
                  onChangeText={setEndereco}
                  onFocus={() => setFocusedField('endereco')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Rua, número, bairro"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </View>

            {/* Botões */}
            <View style={styles.footerButtons}>
              <TouchableOpacity style={styles.btnCancelar} onPress={onClose} activeOpacity={0.8}>
                <Text style={styles.btnCancelarText}>Não usar</Text>
                <View style={styles.kbdSecondary}>
                  <Text style={styles.kbdSecondaryText}>Esc</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity style={styles.btnConfirmar} onPress={handleConfirm} activeOpacity={0.85}>
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                <Text style={styles.btnConfirmarText}>Confirmar</Text>
                <View style={styles.kbdPrimary}>
                  <Text style={styles.kbdPrimaryText}>F10</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: 480,
    maxWidth: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 10,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    color: '#0F172A',
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: 20,
    gap: 14,
  },
  foundBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  foundBannerText: {
    fontSize: 12,
    color: '#15803D',
    fontWeight: '600',
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
  optionalTag: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    height: 44,
    paddingHorizontal: 12,
  },
  inputWrapperFocused: {
    backgroundColor: '#FFFFFF',
    borderColor: '#2563EB',
  },
  inputWrapperValid: {
    borderColor: '#16A34A',
    backgroundColor: '#FFFFFF',
  },
  inputWrapperInvalid: {
    borderColor: '#DC2626',
    backgroundColor: '#FEF2F2',
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    height: '100%',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  validationText: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  btnConfirmar: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  btnConfirmarText: {
    fontSize: 14,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  kbdPrimary: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  kbdPrimaryText: {
    fontSize: 11,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  btnCancelar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  btnCancelarText: {
    fontSize: 14,
    color: '#334155',
    fontWeight: '600',
  },
  kbdSecondary: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  kbdSecondaryText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '700',
  },
});
