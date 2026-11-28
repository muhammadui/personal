import { setArgon2id } from "@personal/client"
import { argon2 } from "react-native-quick-crypto"
import { nodeStyleArgon2id, type NodeStyleArgon2 } from "./quick-crypto-argon2"

// Must run before any sign-in or locked-note code asks for Argon2id.
setArgon2id(nodeStyleArgon2id(argon2 as unknown as NodeStyleArgon2))
