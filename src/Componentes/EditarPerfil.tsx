import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../context/AuthContext";
import styles from "../css/Registro";
import { supabase } from "../lib/supabase";
import { uploadFoto } from "../lib/uploadFoto";

const { width } = Dimensions.get("window");

const DIAS_ESPERA = 3;
const MS_DIA = 24 * 60 * 60 * 1000;
const MS_ESPERA = DIAS_ESPERA * MS_DIA;

/**
 * Devuelve un objeto con:
 *  - puedeEditar: boolean
 *  - esCuentaNueva: boolean (menos de 1 día)
 *  - diasRestantes: número de días que faltan
 *  - horasRestantes: horas restantes (si < 1 día)
 *  - ultimaEdicion: Date | null
 */
const verificarPermiso = (usuario: any) => {
  const ahora = Date.now();
  const creado = new Date(usuario.created_at).getTime();
  const esCuentaNueva = ahora - creado < MS_DIA;

  // Cuentas nuevas (menos de 1 día): sin restricción
  if (esCuentaNueva) {
    return {
      puedeEditar: true,
      esCuentaNueva: true,
      diasRestantes: 0,
      horasRestantes: 0,
      ultimaEdicion: null,
    };
  }

  // Usar updated_at como referencia de última edición
  const ultimaEdicion = new Date(usuario.updated_at).getTime();
  const tiempoTranscurrido = ahora - ultimaEdicion;
  const puedeEditar = tiempoTranscurrido >= MS_ESPERA;

  if (puedeEditar) {
    return {
      puedeEditar: true,
      esCuentaNueva: false,
      diasRestantes: 0,
      horasRestantes: 0,
      ultimaEdicion: new Date(usuario.updated_at),
    };
  }

  const msRestantes = MS_ESPERA - tiempoTranscurrido;
  const diasRestantes = Math.floor(msRestantes / MS_DIA);
  const horasRestantes = Math.ceil((msRestantes % MS_DIA) / (60 * 60 * 1000));

  return {
    puedeEditar: false,
    esCuentaNueva: false,
    diasRestantes,
    horasRestantes,
    ultimaEdicion: new Date(usuario.updated_at),
  };
};

const EditarPerfil = ({ navigation }: any) => {
  const { usuario, recargarUsuario } = useAuth();
  const [cargando, setCargando] = useState(false);
  const [fotoUri, setFotoUri] = useState<string | null>(null);

  const [form, setForm] = useState({
    primerNombre: "",
    segundoNombre: "",
    primerApellido: "",
    segundoApellido: "",
    celular: "",
    rh: "",
    eps: "",
    condicion_medica: "",
    contacto_nombre: "",
    contacto_telefono: "",
    perfil_profesional: "",
  });

  // Calcular permiso de edición
  const permiso = useMemo(() => {
    if (!usuario) return null;
    return verificarPermiso(usuario);
  }, [usuario?.updated_at, usuario?.created_at]);

  useEffect(() => {
    if (!usuario) return;
    setForm({
      primerNombre: usuario.primer_nombre ?? "",
      segundoNombre: usuario.segundo_nombre ?? "",
      primerApellido: usuario.primer_apellido ?? "",
      segundoApellido: usuario.segundo_apellido ?? "",
      celular: usuario.celular ?? "",
      rh: usuario.rh ?? "",
      eps: usuario.eps ?? "",
      condicion_medica: usuario.condicion_medica ?? "",
      contacto_nombre: usuario.contacto_emergencia_nombre ?? "",
      contacto_telefono: usuario.contacto_emergencia_telefono ?? "",
      perfil_profesional: usuario.perfil_profesional ?? "",
    });
  }, [usuario]);

  const set = (campo: string, valor: string) =>
    setForm((prev) => ({ ...prev, [campo]: valor }));

  const seleccionarFoto = async () => {
    if (!permiso?.puedeEditar) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permiso requerido", "Necesitamos acceso a tu galería.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [3, 4],
      quality: 1,
    });
    if (!result.canceled) setFotoUri(result.assets[0].uri);
  };

  const handleGuardar = async () => {
    if (!usuario || !permiso) return;

    // Doble verificación en tiempo de guardado
    const permisoActual = verificarPermiso(usuario);
    if (!permisoActual.puedeEditar) {
      Alert.alert(
        "No puedes editar aún",
        `Debes esperar ${
          permisoActual.diasRestantes > 0
            ? `${permisoActual.diasRestantes} día${permisoActual.diasRestantes > 1 ? "s" : ""}`
            : `${permisoActual.horasRestantes} hora${permisoActual.horasRestantes > 1 ? "s" : ""}`
        } para volver a editar tu perfil.`,
      );
      return;
    }

    if (!form.primerNombre.trim() || !form.primerApellido.trim()) {
      Alert.alert(
        "Campos requeridos",
        "El nombre y apellido son obligatorios.",
      );
      return;
    }

    setCargando(true);
    try {
      const nuevaFotoUrl = fotoUri
        ? await uploadFoto(fotoUri, usuario.id)
        : null;

      const actualizacion: Record<string, any> = {
        primer_nombre: form.primerNombre.trim(),
        segundo_nombre: form.segundoNombre.trim() || null,
        primer_apellido: form.primerApellido.trim(),
        segundo_apellido: form.segundoApellido.trim() || null,
        celular: form.celular.trim() || null,
        rh: form.rh.trim().toUpperCase() || null,
        eps: form.eps.trim() || null,
        condicion_medica: form.condicion_medica.trim() || null,
        contacto_emergencia_nombre: form.contacto_nombre.trim() || null,
        contacto_emergencia_telefono: form.contacto_telefono.trim() || null,
        perfil_profesional: form.perfil_profesional.trim() || null,
        carnet_trasero_completado: true,
      };
      if (nuevaFotoUrl) actualizacion.foto_url = nuevaFotoUrl;

      const { error } = await supabase
        .from("usuarios")
        .update(actualizacion)
        .eq("id", usuario.id);

      if (error) {
        Alert.alert(
          "Error",
          "No se pudo guardar los cambios. Intenta de nuevo.",
        );
        return;
      }

      await recargarUsuario();
      Alert.alert(
        "¡Guardado! ✓",
        "Tu perfil fue actualizado correctamente.\nPodrás editarlo de nuevo en 3 días.",
        [{ text: "Volver", onPress: () => navigation.goBack() }],
      );
    } catch (e: any) {
      Alert.alert("Error inesperado", e?.message ?? "Intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  const fotoMostrar = fotoUri ?? usuario?.foto_url ?? null;
  const bloqueado = permiso ? !permiso.puedeEditar : false;
  const inputOpacity = bloqueado ? 0.45 : 1;

  // ── Banner de tiempo restante ─────────────────────────────────────────────
  const renderBanner = () => {
    if (!permiso) return null;

    if (permiso.esCuentaNueva) {
      return (
        <View
          style={{
            backgroundColor: "#E8F5E9",
            borderRadius: 12,
            padding: 12,
            marginBottom: 20,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Ionicons name="checkmark-circle" size={22} color="#2E7D32" />
          <Text
            style={{
              flex: 1,
              fontSize: width * 0.032,
              color: "#2E7D32",
              fontWeight: "600",
            }}
          >
            Cuenta nueva — puedes editar libremente durante las primeras 24
            horas.
          </Text>
        </View>
      );
    }

    if (bloqueado) {
      const tiempoTexto =
        permiso.diasRestantes > 0
          ? `${permiso.diasRestantes} día${permiso.diasRestantes > 1 ? "s" : ""} y ${permiso.horasRestantes} hora${permiso.horasRestantes !== 1 ? "s" : ""}`
          : `${permiso.horasRestantes} hora${permiso.horasRestantes !== 1 ? "s" : ""}`;

      return (
        <View
          style={{
            backgroundColor: "#FFF3E0",
            borderRadius: 12,
            padding: 14,
            marginBottom: 20,
            borderWidth: 1,
            borderColor: "#FFB74D",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 6,
            }}
          >
            <Ionicons name="time-outline" size={20} color="#E65100" />
            <Text
              style={{
                fontSize: width * 0.038,
                fontWeight: "800",
                color: "#E65100",
              }}
            >
              Edición bloqueada
            </Text>
          </View>
          <Text
            style={{
              fontSize: width * 0.032,
              color: "#BF360C",
              lineHeight: width * 0.048,
            }}
          >
            Solo puedes editar tu perfil cada {DIAS_ESPERA} días.{"\n"}
            Podrás editarlo en:{" "}
            <Text style={{ fontWeight: "800" }}>{tiempoTexto}</Text>
          </Text>
          {permiso.ultimaEdicion && (
            <Text
              style={{ fontSize: width * 0.028, color: "#888", marginTop: 6 }}
            >
              Última edición:{" "}
              {permiso.ultimaEdicion.toLocaleDateString("es-CO", {
                day: "2-digit",
                month: "long",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </Text>
          )}
        </View>
      );
    }

    return (
      <View
        style={{
          backgroundColor: "#F1F8E9",
          borderRadius: 12,
          padding: 12,
          marginBottom: 20,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
        }}
      >
        <Ionicons name="create-outline" size={20} color="#558B2F" />
        <Text style={{ flex: 1, fontSize: width * 0.03, color: "#558B2F" }}>
          Puedes editar tu perfil. Los próximos cambios estarán disponibles en{" "}
          {DIAS_ESPERA} días.
        </Text>
      </View>
    );
  };

  return (
    <View style={styles.fondoinicial}>
      {/* Header */}
      <View
        style={[
          styles.containerfondo,
          {
            height: 140,
            justifyContent: "center",
            alignItems: "flex-start",
            paddingHorizontal: 24,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ marginBottom: 8 }}
        >
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "600" }}>
            ← Volver
          </Text>
        </TouchableOpacity>
        <Text
          style={{
            color: "#fff",
            fontSize: 26,
            fontWeight: "800",
            lineHeight: 30,
          }}
        >
          Editar{"\n"}perfil
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: "#fff" }}
        contentContainerStyle={{
          paddingHorizontal: 24,
          paddingTop: 24,
          paddingBottom: 60,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Banner de estado */}
        {renderBanner()}

        {/* Foto de perfil */}
        <TouchableOpacity
          onPress={seleccionarFoto}
          disabled={bloqueado}
          style={{
            alignSelf: "center",
            marginBottom: 6,
            width: 100,
            height: 133,
            borderRadius: 10,
            backgroundColor: "#fff",
            justifyContent: "center",
            alignItems: "center",
            overflow: "hidden",
            borderWidth: 2,
            borderColor: bloqueado ? "#CCC" : "#2E7D32",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 4,
            elevation: 3,
            opacity: inputOpacity,
          }}
        >
          {fotoMostrar ? (
            <Image
              source={{ uri: fotoMostrar }}
              style={{ width: 100, height: 133 }}
              resizeMode="cover"
            />
          ) : (
            <View style={{ alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: 28 }}>{bloqueado ? "🔒" : "📷"}</Text>
              <Text
                style={{
                  color: bloqueado ? "#CCC" : "#2E7D32",
                  fontSize: 11,
                  fontWeight: "700",
                  textAlign: "center",
                }}
              >
                {bloqueado ? "Bloqueado" : "Foto de\nperfil"}
              </Text>
            </View>
          )}
        </TouchableOpacity>
        <Text
          style={{
            textAlign: "center",
            fontSize: 11,
            color: "#888",
            marginBottom: 20,
          }}
        >
          {bloqueado
            ? "No puedes cambiar la foto hasta que se habilite la edición"
            : "Se guardará con fondo blanco · Toca para cambiar"}
        </Text>

        {/* Datos personales */}
        <Text
          style={{
            fontSize: 13,
            fontWeight: "800",
            color: "#2E7D32",
            marginBottom: 12,
            letterSpacing: 1,
          }}
        >
          DATOS PERSONALES
        </Text>

        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.inputLabel}>Primer nombre *</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              placeholderTextColor="#8B9F8F"
              editable={!bloqueado}
              value={form.primerNombre}
              onChangeText={(v) => set("primerNombre", v)}
            />
          </View>
          <View style={styles.col}>
            <Text style={styles.inputLabel}>Segundo nombre</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              placeholder="OPCIONAL"
              placeholderTextColor="#8B9F8F"
              editable={!bloqueado}
              value={form.segundoNombre}
              onChangeText={(v) => set("segundoNombre", v)}
            />
          </View>
        </View>

        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.inputLabel}>Primer apellido *</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              placeholderTextColor="#8B9F8F"
              editable={!bloqueado}
              value={form.primerApellido}
              onChangeText={(v) => set("primerApellido", v)}
            />
          </View>
          <View style={styles.col}>
            <Text style={styles.inputLabel}>Segundo apellido</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              placeholderTextColor="#8B9F8F"
              editable={!bloqueado}
              value={form.segundoApellido}
              onChangeText={(v) => set("segundoApellido", v)}
            />
          </View>
        </View>

        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.inputLabel}>Celular</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              keyboardType="phone-pad"
              placeholder="+57 300 000 0000"
              placeholderTextColor="#8B9F8F"
              editable={!bloqueado}
              value={form.celular}
              onChangeText={(v) => set("celular", v)}
            />
          </View>
          <View style={styles.colNarrow}>
            <Text style={styles.inputLabel}>RH</Text>
            <TextInput
              style={[styles.input, { opacity: inputOpacity }]}
              placeholder="O+"
              placeholderTextColor="#8B9F8F"
              autoCapitalize="characters"
              editable={!bloqueado}
              value={form.rh}
              onChangeText={(v) => set("rh", v)}
            />
          </View>
        </View>

        {/* Información del carné */}
        <Text
          style={{
            fontSize: 13,
            fontWeight: "800",
            color: "#2E7D32",
            marginTop: 16,
            marginBottom: 12,
            letterSpacing: 1,
          }}
        >
          INFORMACIÓN DEL CARNÉ
        </Text>

        {[
          {
            label: "EPS",
            campo: "eps",
            placeholder: "Ej: Compensar EPS",
            keyboard: "default",
          },
          {
            label: "Condición médica",
            campo: "condicion_medica",
            placeholder: "Ej: Ninguna",
            keyboard: "default",
          },
          {
            label: "Contacto de emergencia",
            campo: "contacto_nombre",
            placeholder: "Nombre y parentesco",
            keyboard: "default",
          },
          {
            label: "Teléfono de emergencia",
            campo: "contacto_telefono",
            placeholder: "+57 300 000 0000",
            keyboard: "phone-pad",
          },
        ].map((f) => (
          <View key={f.campo}>
            <Text style={styles.inputLabel}>{f.label}</Text>
            <TextInput
              style={[
                styles.input,
                { marginBottom: 12, opacity: inputOpacity },
              ]}
              placeholder={f.placeholder}
              placeholderTextColor="#8B9F8F"
              keyboardType={f.keyboard as any}
              editable={!bloqueado}
              value={(form as any)[f.campo]}
              onChangeText={(v) => set(f.campo, v)}
            />
          </View>
        ))}

        <Text style={styles.inputLabel}>Perfil profesional</Text>
        <TextInput
          style={[
            styles.input,
            {
              height: 90,
              textAlignVertical: "top",
              paddingTop: 12,
              marginBottom: 24,
              opacity: inputOpacity,
            },
          ]}
          placeholder="Breve descripción de tus habilidades y gustos"
          placeholderTextColor="#8B9F8F"
          multiline
          editable={!bloqueado}
          value={form.perfil_profesional}
          onChangeText={(v) => set("perfil_profesional", v)}
        />

        <TouchableOpacity
          style={[styles.button, (cargando || bloqueado) && { opacity: 0.5 }]}
          onPress={
            bloqueado
              ? () =>
                  Alert.alert(
                    "Edición bloqueada",
                    `Podrás editar tu perfil en ${permiso?.diasRestantes ?? 0} día${(permiso?.diasRestantes ?? 0) !== 1 ? "s" : ""}.`,
                  )
              : handleGuardar
          }
          disabled={cargando}
        >
          {cargando ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>
              {bloqueado ? "🔒  EDICIÓN BLOQUEADA" : "GUARDAR CAMBIOS"}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

export default EditarPerfil;
