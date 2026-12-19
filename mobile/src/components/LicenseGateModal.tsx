import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import LicenseService, { LicenseStatusResponse } from '../services/LicenseService';
import { registerLicenseRequiredListener } from '../services/api';

/**
 * Modal automático de Ativação / Trial / Solicitação ao Suporte do KeyGuard.
 * Aparece quando o KeyGuard está ativo e a máquina ainda não possui licença válida
 * (ou quando a API retorna 402 LICENSE_REQUIRED).
 */
export default function LicenseGateModal() {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<LicenseStatusResponse | null>(null);
  const [licenseKey, setLicenseKey] = useState('');
  const [trialEmail, setTrialEmail] = useState('');
  const [showSupportForm, setShowSupportForm] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const checkStatus = useCallback(async () => {
    const res = await LicenseService.getStatus();
    if (!res) return;
    setStatus(res);
    if (res.enforced && !res.valid) {
      setFeedback(res.error || 'Este sistema precisa de uma licença ativa para continuar.');
      setVisible(true);
    } else {
      setVisible(false);
      setFeedback(null);
      setSuccessMsg(null);
    }
  }, []);

  useEffect(() => {
    checkStatus();
    const unsubscribe = registerLicenseRequiredListener((payload: any) => {
      setFeedback(payload?.message || 'Licença do sistema inválida ou expirada.');
      setVisible(true);
      checkStatus();
    });
    return unsubscribe;
  }, [checkStatus]);

  const handleActivate = async () => {
    if (!licenseKey.trim()) {
      setFeedback('Informe a chave de licença recebida.');
      return;
    }
    setLoading(true);
    setFeedback(null);
    setSuccessMsg(null);
    try {
      const res = await LicenseService.activate(licenseKey.trim());
      setStatus(res);
      if (res?.valid) {
        setVisible(false);
        setLicenseKey('');
      } else {
        setFeedback(res?.error || 'Não foi possível ativar esta chave.');
      }
    } catch (e: any) {
      setFeedback(typeof e === 'string' ? e : 'Erro ao ativar a licença.');
    } finally {
      setLoading(false);
    }
  };

  const handleStartTrial = async () => {
    setLoading(true);
    setFeedback(null);
    setSuccessMsg(null);
    try {
      const res = await LicenseService.startTrial(trialEmail.trim() || undefined);
      setStatus(res);
      if (res?.valid) {
        setVisible(false);
      } else {
        setFeedback(res?.error || 'Não foi possível iniciar o período de avaliação.');
      }
    } catch (e: any) {
      setFeedback(typeof e === 'string' ? e : 'Erro ao iniciar avaliação gratuita.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecheck = async () => {
    setLoading(true);
    setFeedback(null);
    setSuccessMsg(null);
    try {
      if (status?.hasStoredToken) {
        const res = await LicenseService.validateOnline();
        setStatus(res);
        if (res?.valid) {
          setVisible(false);
          return;
        }
        setFeedback(res?.error || 'Licença ainda não está ativa.');
        return;
      }
      await checkStatus();
    } catch (e: any) {
      setFeedback(typeof e === 'string' ? e : 'Não foi possível revalidar a licença online.');
      await checkStatus();
    } finally {
      setLoading(false);
    }
  };

  const handleRequestSupport = async () => {
    if (companyName.trim().length < 2) {
      setFeedback('Informe o nome da empresa ou estabelecimento.');
      return;
    }
    if (!contactEmail.trim() && !contactPhone.trim()) {
      setFeedback('Informe um e-mail ou WhatsApp/telefone para receber o código.');
      return;
    }
    setLoading(true);
    setFeedback(null);
    setSuccessMsg(null);
    try {
      const res = await LicenseService.requestSupport({
        companyName: companyName.trim(),
        contactEmail: contactEmail.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
      });
      setSuccessMsg(
        res?.message ||
          'Solicitação enviada ao suporte! Assim que receber o código KG-..., digite-o acima para liberar.'
      );
      setShowSupportForm(false);
    } catch (e: any) {
      setFeedback(typeof e === 'string' ? e : 'Não foi possível enviar a solicitação ao suporte.');
    } finally {
      setLoading(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.iconWrap}>
              <Ionicons name="lock-closed" size={30} color="#7B1FA2" />
            </View>

            <Text style={styles.title}>Ativação do Sistema</Text>
            <Text style={styles.subtitle}>
              Informe sua chave de licença, solicite ao suporte ou inicie o período de avaliação gratuita.
            </Text>

            {status?.hardwareId ? (
              <Text style={styles.hwText}>
                ID da Máquina: {status.hardwareId.slice(0, 16)}...
              </Text>
            ) : null}

            {successMsg ? (
              <View style={styles.successBox}>
                <Text style={styles.successText}>✅ {successMsg}</Text>
              </View>
            ) : null}

            {feedback ? (
              <View style={styles.alertBox}>
                <Text style={styles.alertText}>⚠️ {feedback}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Chave de Licença</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: KG-XXXX-XXXX-XXXX-XXXX"
              value={licenseKey}
              onChangeText={setLicenseKey}
              autoCapitalize="characters"
              autoCorrect={false}
            />

            <TouchableOpacity
              style={[styles.primaryBtn, loading && styles.disabled]}
              onPress={handleActivate}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Ativar Licença</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.supportToggleBtn, loading && styles.disabled]}
              onPress={() => {
                setShowSupportForm((prev) => !prev);
                setFeedback(null);
              }}
              disabled={loading}
            >
              <Ionicons
                name={showSupportForm ? 'chevron-up' : 'mail-outline'}
                size={16}
                color="#7B1FA2"
              />
              <Text style={styles.supportToggleText}>
                {showSupportForm ? 'Fechar solicitação ao suporte' : 'Solicitar licença ao suporte'}
              </Text>
            </TouchableOpacity>

            {showSupportForm ? (
              <View style={styles.supportBox}>
                <Text style={styles.label}>Nome da empresa / cliente *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: Bar do João"
                  value={companyName}
                  onChangeText={setCompanyName}
                />

                <Text style={styles.label}>E-mail para receber o código</Text>
                <TextInput
                  style={styles.input}
                  placeholder="contato@empresa.com.br"
                  value={contactEmail}
                  onChangeText={setContactEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />

                <Text style={styles.label}>WhatsApp / Telefone</Text>
                <TextInput
                  style={styles.input}
                  placeholder="(11) 99999-9999"
                  value={contactPhone}
                  onChangeText={setContactPhone}
                  keyboardType="phone-pad"
                />

                <TouchableOpacity
                  style={[styles.supportSubmitBtn, loading && styles.disabled]}
                  onPress={handleRequestSupport}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Enviar pedido ao suporte</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.divider} />

            <Text style={styles.label}>Ou teste gratuitamente (Trial)</Text>
            <TextInput
              style={styles.input}
              placeholder="Seu e-mail (opcional)"
              value={trialEmail}
              onChangeText={setTrialEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={handleStartTrial}
                disabled={loading}
              >
                <Text style={styles.secondaryBtnText}>Iniciar Trial</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={handleRecheck}
                disabled={loading}
              >
                <Text style={styles.secondaryBtnText}>Verificar Novamente</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 22,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  iconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#F3E5F5',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: '#4B5563',
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 12,
  },
  hwText: {
    fontSize: 11,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 10,
  },
  successBox: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  successText: {
    fontSize: 12,
    color: '#065F46',
  },
  alertBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  alertText: {
    fontSize: 12,
    color: '#B91C1C',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 10,
    backgroundColor: '#F9FAFB',
  },
  primaryBtn: {
    backgroundColor: '#7B1FA2',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 15,
  },
  supportToggleBtn: {
    marginTop: 10,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D8B4FE',
    backgroundColor: '#FAF5FF',
  },
  supportToggleText: {
    color: '#7B1FA2',
    fontWeight: '600',
    fontSize: 13,
  },
  supportBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  supportSubmitBtn: {
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 14,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#1F2937',
    fontWeight: '600',
    fontSize: 13,
  },
  disabled: {
    opacity: 0.6,
  },
});
