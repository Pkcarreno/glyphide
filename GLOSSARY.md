# Glyphide Execution System

The execution boundary between the Glyphide host and sandboxed language engines.

## Language

### Messaging

**Transport**:
A raw link that moves unvalidated messages between the host and an execution engine.
_Avoid_: Message Channel, Worker wrapper

**Message Bus**:
The validated messaging boundary over a Transport that enforces the protocol contract and routes messages by category.
_Avoid_: Channel, RPC broker

### Execution Lifecycle

**Terminate**:
Permanent destruction of an execution engine and its Transport without recovery.
_Avoid_: Stop, Kill, Dispose

**Interrupt**:
Forced halt of a blocked execution by destroying the Transport and automatically recovering a fresh engine instance.
_Avoid_: Cancel, Abort

**Abort**:
Cooperative cancellation of a single in-flight request without destroying the execution engine.
_Avoid_: Interrupt, Kill
