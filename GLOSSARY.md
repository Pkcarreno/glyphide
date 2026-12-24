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

**Reset**:
Recreation of the guest execution context inside an existing engine runtime, clearing guest state and pending async work without destroying the Transport or WASM module.
_Avoid_: Restart, Reload, Clear

### Output

**Output Entry**:
One record that guest code or the host emits to the output, such as one console call or one system message. Each folded repeat counts as a separate Output Entry.
_Avoid_: Line, Log, Message

**Output Row**:
The visible unit of the output view. One Output Row can fold consecutive identical Output Entries into one repeat counter.
_Avoid_: Line, Entry

**Retained Entry**:
An Output Entry that the output memory still holds.
_Avoid_: Visible entry, Kept entry

**Dropped Entry**:
An Output Entry that was permanently removed, oldest first, to keep the output within its Output Memory Limit.
_Avoid_: Omitted entry, Hidden entry, Evicted entry (in user-facing text)

**Output Memory Limit**:
The maximum memory that the output of one execution engine can use before the oldest Output Entries are dropped.
_Avoid_: Budget (in user-facing text), Buffer size

### Sandboxing

**Host Bridge**:
A controlled binding that exposes a Worker host API to guest code under sandbox policies and context-generation tracking.
_Avoid_: Polyfill, Shim, Global injection

### Configuration

**Editor Setting**:
A global user preference for the editor interface or behavior. The editor persists it locally and applies changes immediately without a Reset of the execution engine.
_Avoid_: Engine setting, Option, Config

**Engine Parameter**:
A runtime initialization value scoped to one execution engine. It takes effect only after an explicit Apply action that re-initializes the execution engine.
_Avoid_: Editor setting, Preference, Flag
