import Constants from "expo-constants";
import { Platform } from "react-native";
import { Y_VERSION } from "@getpaseo/protocol/ypaseo/version";
import {
  resolveNativeClientIdentity,
  type AppClientIdentity,
  type NativePlatformConstantsInput,
} from "./client-info-parsers";

export function resolveAppClientIdentity(): AppClientIdentity {
  const identity = resolveNativeClientIdentity({
    os: Platform.OS,
    version: Platform.Version,
    constants: Platform.constants as NativePlatformConstantsInput | undefined,
    deviceName: Constants.deviceName,
  });
  return { ...identity, clientInfo: { ...identity.clientInfo, yVersion: Y_VERSION } };
}
