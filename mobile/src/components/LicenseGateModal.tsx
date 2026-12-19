import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
 * Modal automático de Ativação / Trial do KeyGuard.
 * Só aparece quando o KeyGuard está configurado no servidor e a máquina
 * ainda não possui licença válida (ou quando a API retorna 402 LICENSE_REQUIRED).
 * Não exibe URLs nem credenciais internas ao cliente final.
 */
export default function LicenseGateModal() {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<LicenseStatusResponse | null>(null);
  const [licenseKey, setLicenseKey] = useState('');
  const [trialEmail, setTrialEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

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

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name="lock-closed" size={30} color="#7B1FA2" />
          </View>

          <Text style={styles.title}>Ativação do Sistema</Text>
          <Text style={styles.subtitle}>
            Informe sua chave de licença ou inicie o período de avaliação gratuita.
          </Text>

          {status?.hardwareId ? (
            <Text style={styles.hwText}>
              ID da Máquina: {status.hardwareId.slice(0, 16)}...
            </Text>
          ) : null}

          {feedback ? (
            <View style={styles.alertBox}>
              <Text style={styles.alertText}>⚠️ {feedback}</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Chave de Licença</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: BAR-XXXX-XXXX-XXXX"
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
              onPress={checkStatus}
              disabled={loading}
            >
              <Text style={styles.secondaryBtnText}>Verificar Novamente</Text>
            </TouchableOpacity>
          </View>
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
